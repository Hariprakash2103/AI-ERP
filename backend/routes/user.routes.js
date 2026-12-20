const express = require('express');
const router = express.Router();
const User = require('../models/user.model');
const Role = require('../models/role.model');
const Session = require('../models/session.model');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const { resolvePermissions } = require('../utils/permissionResolver');
const sessionService = require('../services/session.service');
const auditService = require('../services/audit.service');

// 0. GET CURRENT USER EFFECTIVE PERMISSIONS
router.get('/me/effective-permissions', auth, async (req, res) => {
  try {
    const matrix = await resolvePermissions(req.user);
    res.json(matrix);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 1. GET ALL USERS
router.get('/', auth, authorizePermission('user.view'), async (req, res) => {
  try {
    const users = await User.find({}, '-password').populate('roles', 'name code');
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 1b. GET CURRENT USER OWN PROFILE (no special permission needed — self-read)
router.get('/me', auth, async (req, res) => {
  try {
    const user = await User.findById(req.user._id, '-password').populate('roles', 'name code description');
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. GET SINGLE USER DETAILS (requires user.view)
router.get('/:id', auth, authorizePermission('user.view'), async (req, res) => {
  try {
    const user = await User.findById(req.params.id, '-password').populate('roles');
    if (!user) return res.status(404).json({ error: 'User not found' });
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. CREATE USER
router.post('/', auth, authorizePermission('user.create'), async (req, res) => {
  try {
    const { username, email, password, name, phone, roles, directPermissionOverrides } = req.body;
    
    // Check if user exists
    const existing = await User.findOne({ $or: [{ username }, { email }] });
    if (existing) {
      return res.status(400).json({ error: 'Username or Email is already registered' });
    }

    const newUser = new User({
      username,
      email,
      password, // pre-save hashes it
      name,
      phone,
      roles: roles || [],
      directPermissionOverrides: directPermissionOverrides || [],
      status: 'ACTIVE',
      createdBy: req.user._id
    });

    await newUser.save();

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'USER_CREATED',
      module: 'USERS',
      targetUserId: newUser._id,
      resourceType: 'User',
      resourceName: newUser.username,
      description: `Created new user account: ${newUser.username}`,
      newValues: { username, email, name, phone, roles },
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    const returnedUser = await User.findById(newUser._id, '-password').populate('roles');
    res.status(201).json(returnedUser);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. UPDATE USER (ROLES, OVERRIDES, STATUS)
router.put('/:id', auth, authorizePermission('user.update'), async (req, res) => {
  try {
    const { name, phone, roles, directPermissionOverrides, status } = req.body;
    
    const oldUser = await User.findById(req.params.id).populate('roles');
    if (!oldUser) return res.status(404).json({ error: 'User not found' });

    // Protect last active Super Admin from deactivation or role changes
    const isSuperAdmin = oldUser.roles.some(r => r.code === 'SUPER_ADMIN');
    if (isSuperAdmin && (status !== 'ACTIVE' || !roles.some(async (rId) => {
      const r = await Role.findById(rId);
      return r && r.code === 'SUPER_ADMIN';
    }))) {
      // Count total active Super Admins
      const superAdminRole = await Role.findOne({ code: 'SUPER_ADMIN' });
      if (superAdminRole) {
        const count = await User.countDocuments({ roles: superAdminRole._id, status: 'ACTIVE' });
        if (count <= 1 && (status !== 'ACTIVE' || !roles.includes(String(superAdminRole._id)))) {
          return res.status(403).json({ error: 'Forbidden: Cannot delete, deactivate, or strip privileges from the last active Super Admin' });
        }
      }
    }

    const updateBody = {
      name,
      phone,
      roles,
      directPermissionOverrides,
      status,
      updatedBy: req.user._id
    };

    if (status === 'ACTIVE') {
      updateBody.failedLoginAttempts = 0;
      updateBody.lockedUntil = null;
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.params.id,
      updateBody,
      { new: true }
    ).populate('roles');

    // Revoke all sessions if deactivated, suspended, or locked
    if (status !== 'ACTIVE' && oldUser.status === 'ACTIVE') {
      await sessionService.revokeAllSessions(updatedUser._id);
    }

    // Audit logs differences
    const changedFields = [];
    const oldValues = {};
    const newValues = {};

    if (oldUser.status !== status) {
      changedFields.push('status');
      oldValues.status = oldUser.status;
      newValues.status = status;
    }
    if (oldUser.name !== name) {
      changedFields.push('name');
      oldValues.name = oldUser.name;
      newValues.name = name;
    }

    // Log update audit event
    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: oldUser.status !== status ? `USER_${status}` : 'USER_UPDATED',
      module: 'USERS',
      targetUserId: updatedUser._id,
      resourceType: 'User',
      resourceName: updatedUser.username,
      description: oldUser.status !== status
        ? `Account status changed for user ${updatedUser.username} from ${oldUser.status} to ${status}`
        : `User profile updated for ${updatedUser.username}. Changed fields: ${changedFields.join(', ')}`,
      oldValues,
      newValues,
      changedFields,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.json(updatedUser);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. RESET PASSWORD
router.put('/:id/reset-password', auth, authorizePermission('user.reset_password'), async (req, res) => {
  try {
    const { password } = req.body;
    if (!password) return res.status(400).json({ error: 'Password is required' });

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    user.password = password; // pre-save hook will hash it
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    if (user.status === 'LOCKED') user.status = 'ACTIVE';

    await user.save();

    // Revoke all active sessions for this user on password reset (security requirement)
    await sessionService.revokeAllSessions(user._id);

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'USER_PASSWORD_RESET',
      module: 'USERS',
      targetUserId: user._id,
      resourceType: 'User',
      resourceName: user.username,
      description: `Password reset successfully for user account: ${user.username}`,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.json({ message: 'Password reset completed and active sessions revoked.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. FORCE LOGOUT USER
router.post('/:id/force-logout', auth, authorizePermission('user.force_logout'), async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    await sessionService.revokeAllSessions(user._id);

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'USER_FORCE_LOGOUT',
      module: 'USERS',
      targetUserId: user._id,
      resourceType: 'User',
      resourceName: user.username,
      description: `Forced logout applied to user ${user.username}. All active sessions terminated.`,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.json({ message: `Successfully logged out user ${user.username} from all devices.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. GET USER ACTIVE SESSIONS
router.get('/:id/sessions', auth, authorizePermission('user.view_sessions'), async (req, res) => {
  try {
    const sessions = await Session.find({ userId: req.params.id }).sort({ lastActiveTime: -1 });
    res.json(sessions);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 8. REVOKE SPECIFIC SESSION
router.post('/:id/sessions/:sid/revoke', auth, authorizePermission('user.revoke_sessions'), async (req, res) => {
  try {
    const session = await Session.findOne({ sid: req.params.sid, userId: req.params.id });
    if (!session) return res.status(404).json({ error: 'Session not found' });

    session.status = 'REVOKED';
    await session.save();

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'SESSION_REVOKED',
      module: 'SECURITY',
      targetUserId: req.params.id,
      description: `Revoked active session ${req.params.sid.substring(0, 8)}… for user id ${req.params.id}`,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.json({ message: 'Session revoked successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 9. GET USER EFFECTIVE PERMISSIONS
router.get('/:id/effective-permissions', auth, authorizePermission('permission.view'), async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const matrix = await resolvePermissions(user);
    res.json(matrix);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
