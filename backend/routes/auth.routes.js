const express = require('express');
const router = express.Router();
const User = require('../models/user.model');
const jwt = require('jsonwebtoken');
const { resolvePermissions } = require('../utils/permissionResolver');
const auth = require('../middleware/auth.middleware');
const sessionService = require('../services/session.service');
const auditService = require('../services/audit.service');
const { getClientIp } = require('../utils/clientIp');
require('dotenv').config();

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes

router.post('/login', async (req, res) => {
  const ipAddress = getClientIp(req);
  const userAgent = req.headers['user-agent'] || '';

  try {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      return res.status(400).json({ message: 'Username and password are required' });
    }
    const cleanUsername = username.trim();

    const user = await User.findOne({ username: cleanUsername }).populate('roles');
    if (!user) {
      await auditService.log({
        actorName: cleanUsername,
        action: 'LOGIN_FAILED',
        module: 'AUTH',
        description: `Failed login attempt for unknown username: ${cleanUsername}`,
        status: 'FAILED',
        severity: 'MEDIUM',
        ipAddress,
        userAgent
      });
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      await auditService.log({
        actorUserId: user._id,
        actorName: user.username,
        action: 'LOGIN_FAILED',
        module: 'AUTH',
        description: `Blocked login attempt on temporarily locked account: ${user.username}`,
        status: 'FAILED',
        severity: 'HIGH',
        ipAddress,
        userAgent
      });
      return res.status(403).json({ message: 'Account is temporarily locked due to failed login attempts. Please try again later.' });
    }

    if (user.status && user.status !== 'ACTIVE' && !(user.status === 'LOCKED' && (!user.lockedUntil || user.lockedUntil <= now))) {
      await auditService.log({
        actorUserId: user._id,
        actorName: user.username,
        action: 'LOGIN_FAILED',
        module: 'AUTH',
        description: `Blocked login attempt on ${user.status.toLowerCase()} account: ${user.username}`,
        status: 'FAILED',
        severity: 'MEDIUM',
        ipAddress,
        userAgent
      });
      return res.status(403).json({ message: `Account is ${user.status.toLowerCase()}. Please contact administrator.` });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      const attempts = (user.failedLoginAttempts || 0) + 1;
      const shouldLock = attempts >= MAX_FAILED_ATTEMPTS;
      user.failedLoginAttempts = attempts;
      if (shouldLock) {
        user.lockedUntil = new Date(Date.now() + LOCK_DURATION_MS);
        user.status = 'LOCKED';
      }
      await user.save();

      await auditService.log({
        actorUserId: user._id,
        actorName: user.username,
        action: shouldLock ? 'USER_LOCKED' : 'LOGIN_FAILED',
        module: 'AUTH',
        description: shouldLock
          ? `Account ${user.username} locked after ${attempts} consecutive failed login attempts.`
          : `Failed login attempt (${attempts}/${MAX_FAILED_ATTEMPTS}) for user: ${user.username}`,
        status: 'FAILED',
        severity: shouldLock ? 'HIGH' : 'MEDIUM',
        ipAddress,
        userAgent
      });
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    // Reset lockout counters on successful login
    if (user.failedLoginAttempts > 0 || user.lockedUntil || user.status === 'LOCKED') {
      user.failedLoginAttempts = 0;
      user.lockedUntil = null;
      if (user.status === 'LOCKED') user.status = 'ACTIVE';
      await user.save();
    }

    const primaryRole = (user.roles && user.roles.length > 0) ? user.roles[0] : null;
    const roleCode = primaryRole?.code || (user.role === 'admin' ? 'SUPER_ADMIN' : 'STAFF');
    const roleName = primaryRole?.name || (roleCode === 'SUPER_ADMIN' ? 'Super Admin' : 'Staff');

    const sid = await sessionService.createSession(user._id, req);

    const token = jwt.sign({
      id: user._id,
      _id: user._id,
      sid,
      username: user.username,
      name: user.name || user.username,
      role: user.role,
      roleCode,
      roleName
    }, process.env.JWT_SECRET, { expiresIn: '8h' });

    const permissionsMatrix = await resolvePermissions(user);

    await auditService.log({
      actorUserId: user._id,
      actorName: user.username,
      action: 'LOGIN_SUCCESS',
      module: 'AUTH',
      description: `User ${user.username} logged in successfully.`,
      status: 'SUCCESS',
      severity: 'INFO',
      ipAddress,
      userAgent
    });

    res.json({
      token,
      user: {
        _id: user._id,
        id: user._id,
        username: user.username,
        name: user.name || user.username,
        email: user.email,
        phone: user.phone || '',
        role: user.role,
        roleCode,
        roleName,
        roles: user.roles || []
      },
      permissions: permissionsMatrix
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ message: 'Login failed' });
  }
});

router.post('/logout', auth, async (req, res) => {
  try {
    if (req.user.sid) {
      await sessionService.revokeSession(req.user.sid);
    }
    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'LOGOUT',
      module: 'AUTH',
      description: `User ${req.user.username} logged out.`,
      status: 'SUCCESS',
      severity: 'INFO',
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent'] || ''
    });
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Logout failed' });
  }
});

router.get('/me', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id || req.user.id, '-password').populate('roles');
    if (!user) return res.status(404).json({ message: 'User not found' });

    const primaryRole = (user.roles && user.roles.length > 0) ? user.roles[0] : null;
    const roleCode = primaryRole?.code || (user.role === 'admin' ? 'SUPER_ADMIN' : 'STAFF');
    const roleName = primaryRole?.name || (roleCode === 'SUPER_ADMIN' ? 'Super Admin' : 'Staff');

    res.json({
      _id: user._id,
      id: user._id,
      username: user.username,
      name: user.name || user.username,
      email: user.email,
      phone: user.phone || '',
      role: user.role,
      roleCode,
      roleName,
      roles: user.roles || []
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
