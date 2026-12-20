const express = require('express');
const router = express.Router();
const Role = require('../models/role.model');
const User = require('../models/user.model');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const auditService = require('../services/audit.service');

// 1. GET ALL ROLES
router.get('/', auth, authorizePermission('role.view'), async (req, res) => {
  try {
    const roles = await Role.find();
    res.json(roles);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. GET SINGLE ROLE DETAILS
router.get('/:id', auth, authorizePermission('role.view'), async (req, res) => {
  try {
    const role = await Role.findById(req.params.id);
    if (!role) return res.status(404).json({ error: 'Role not found' });
    res.json(role);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. CREATE ROLE
router.post('/', auth, authorizePermission('role.create'), async (req, res) => {
  try {
    const { name, code, description, permissions, status } = req.body;
    
    // Check if code or name already exists
    const existing = await Role.findOne({ $or: [{ name }, { code }] });
    if (existing) {
      return res.status(400).json({ error: 'Role Name or Code already exists' });
    }

    const newRole = new Role({
      name,
      code: code.toUpperCase(),
      description,
      permissions: permissions || [],
      status: status || 'ACTIVE',
      isSystemRole: false,
      createdBy: req.user._id
    });

    await newRole.save();

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'ROLE_CREATED',
      module: 'ROLES',
      resourceType: 'Role',
      resourceId: newRole._id,
      resourceName: newRole.name,
      description: `Created dynamic role: ${newRole.name} (${newRole.code})`,
      newValues: { name, code, permissions },
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.status(201).json(newRole);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. UPDATE ROLE
router.put('/:id', auth, authorizePermission('role.update'), async (req, res) => {
  try {
    const { name, description, permissions, status } = req.body;
    const oldRole = await Role.findById(req.params.id);
    if (!oldRole) return res.status(404).json({ error: 'Role not found' });

    // Protect Super Admin system role from modification of status or permissions
    if (oldRole.code === 'SUPER_ADMIN' && (status !== 'ACTIVE' || permissions.length < oldRole.permissions.length)) {
      return res.status(403).json({ error: 'Forbidden: Cannot deactivate or remove permissions from the Super Admin role' });
    }

    const updatedRole = await Role.findByIdAndUpdate(
      req.params.id,
      {
        name: oldRole.isSystemRole ? oldRole.name : name, // do not allow renaming system roles
        description,
        permissions: permissions || [],
        status,
        updatedBy: req.user._id
      },
      { new: true }
    );

    // Track changed fields
    const changedFields = [];
    const oldValues = {};
    const newValues = {};

    if (oldRole.status !== status) {
      changedFields.push('status');
      oldValues.status = oldRole.status;
      newValues.status = status;
    }
    
    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'ROLE_UPDATED',
      module: 'ROLES',
      resourceType: 'Role',
      resourceId: updatedRole._id,
      resourceName: updatedRole.name,
      description: `Role settings updated for '${updatedRole.name}'`,
      oldValues,
      newValues,
      changedFields,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.json(updatedRole);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. CLONE ROLE
router.post('/:id/clone', auth, authorizePermission('role.clone'), async (req, res) => {
  try {
    const { newName, newCode } = req.body;
    if (!newName || !newCode) {
      return res.status(400).json({ error: 'New Name and New Code are required to clone a role' });
    }

    const sourceRole = await Role.findById(req.params.id);
    if (!sourceRole) return res.status(404).json({ error: 'Source role not found' });

    const existing = await Role.findOne({ $or: [{ name: newName }, { code: newCode }] });
    if (existing) {
      return res.status(400).json({ error: 'A role with that Name or Code already exists' });
    }

    const cloned = new Role({
      name: newName,
      code: newCode.toUpperCase(),
      description: `Cloned from ${sourceRole.name}. ${sourceRole.description || ''}`,
      permissions: sourceRole.permissions,
      status: 'ACTIVE',
      isSystemRole: false,
      createdBy: req.user._id
    });

    await cloned.save();

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'ROLE_CREATED',
      module: 'ROLES',
      resourceType: 'Role',
      resourceId: cloned._id,
      resourceName: cloned.name,
      description: `Cloned role '${sourceRole.name}' to create '${cloned.name}' (${cloned.code})`,
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.status(201).json(cloned);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. DELETE ROLE
router.delete('/:id', auth, authorizePermission('role.delete'), async (req, res) => {
  try {
    const role = await Role.findById(req.params.id);
    if (!role) return res.status(404).json({ error: 'Role not found' });

    // Prevent deletion of system roles
    if (role.isSystemRole) {
      return res.status(403).json({ error: `Forbidden: '${role.name}' is a system default role and cannot be deleted.` });
    }

    // Check if any active user is currently assigned to this role
    const assignedUsersCount = await User.countDocuments({ roles: role._id, status: 'ACTIVE' });
    if (assignedUsersCount > 0) {
      return res.status(403).json({
        error: `Forbidden: Cannot delete role '${role.name}' because it is assigned to ${assignedUsersCount} active users.`
      });
    }

    await Role.findByIdAndDelete(req.params.id);

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'ROLE_DELETED',
      module: 'ROLES',
      resourceType: 'Role',
      resourceId: role._id,
      resourceName: role.name,
      description: `Role '${role.name}' was permanently deleted.`,
      oldValues: { name: role.name, code: role.code },
      ipAddress: req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress,
      userAgent: req.headers['user-agent']
    });

    res.json({ message: `Role '${role.name}' deleted successfully.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 7. GET USERS ASSIGNED TO ROLE
router.get('/:id/users', auth, authorizePermission('role.view'), async (req, res) => {
  try {
    const users = await User.find({ roles: req.params.id }, 'username email name status');
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
