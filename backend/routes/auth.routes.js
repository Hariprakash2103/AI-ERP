const express = require('express');
const router = express.Router();
const User = require('../models/user.model');
const jwt = require('jsonwebtoken');
const { resolvePermissions } = require('../utils/permissionResolver');
const auth = require('../middleware/auth.middleware');
require('dotenv').config();

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await User.findOne({ username }).populate('roles');
    if (!user) return res.status(401).json({ message: 'Invalid credentials' });

    if (user.status && user.status !== 'ACTIVE') {
      return res.status(403).json({ message: `Account is ${user.status.toLowerCase()}. Please contact administrator.` });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) return res.status(401).json({ message: 'Invalid credentials' });

    const primaryRole = (user.roles && user.roles.length > 0) ? user.roles[0] : null;
    const roleCode = primaryRole?.code || (user.role === 'admin' ? 'SUPER_ADMIN' : 'STAFF');
    const roleName = primaryRole?.name || (roleCode === 'SUPER_ADMIN' ? 'Super Admin' : 'Staff');

    const token = jwt.sign({
      id: user._id,
      _id: user._id,
      username: user.username,
      name: user.name || user.username,
      role: user.role,
      roleCode,
      roleName
    }, process.env.JWT_SECRET, { expiresIn: '8h' });

    const permissionsMatrix = await resolvePermissions(user);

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
    res.status(500).json({ message: err.message || 'Login failed' });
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
