const Role = require('../models/role.model');
const Permission = require('../models/permission.model');
const User = require('../models/user.model');

async function resolvePermissions(user) {
  if (!user) {
    return { isSuperAdmin: false, permissions: {}, allAllowed: false };
  }

  // If user is a plain JWT payload or not fully populated, fetch from database
  let userDoc = user;
  if (!user.populate || typeof user.populate !== 'function') {
    userDoc = await User.findById(user._id || user.id).populate('roles');
    if (!userDoc) {
      return { isSuperAdmin: false, permissions: {}, allAllowed: false };
    }
  }

  // Populate roles if they aren't already populated
  let roles = [];
  if (userDoc.populated && userDoc.populated('roles')) {
    roles = userDoc.roles || [];
  } else {
    const populated = await userDoc.populate('roles');
    roles = populated.roles || [];
  }
  
  // Check if user is Super Admin
  const isSuperAdmin = roles.some(r => r.code === 'SUPER_ADMIN' && r.status === 'ACTIVE');
  
  // If Super Admin, they have all system permissions
  if (isSuperAdmin) {
    const allPerms = await Permission.find({ status: 'ACTIVE' });
    const resolved = {};
    allPerms.forEach(p => {
      resolved[p.key] = {
        allowed: true,
        source: 'Super Admin',
        roleVal: 'ALLOW',
        overrideVal: 'INHERIT'
      };
    });
    return {
      isSuperAdmin: true,
      permissions: resolved,
      allAllowed: true
    };
  }

  const resolved = {};
  
  // 1. Gather all permissions from ACTIVE roles (Role ALLOW)
  roles.forEach(role => {
    if (role.status !== 'ACTIVE') return;
    (role.permissions || []).forEach(perm => {
      resolved[perm] = {
        allowed: true,
        source: role.name,
        roleVal: 'ALLOW',
        overrideVal: 'INHERIT'
      };
    });
  });

  // 2. Apply user custom overrides (Explicit User ALLOW / DENY)
  (userDoc.directPermissionOverrides || []).forEach(override => {
    const key = override.permissionKey;
    const type = override.overrideType;

    if (type === 'ALLOW') {
      resolved[key] = {
        allowed: true,
        source: 'User Custom Override',
        roleVal: resolved[key] ? 'ALLOW' : 'DENY',
        overrideVal: 'ALLOW'
      };
    } else if (type === 'DENY') {
      resolved[key] = {
        allowed: false,
        source: 'User Custom Override',
        roleVal: resolved[key] ? 'ALLOW' : 'DENY',
        overrideVal: 'DENY'
      };
    } else if (type === 'INHERIT') {
      // Revert to role settings
      if (resolved[key]) {
        resolved[key].overrideVal = 'INHERIT';
      }
    }
  });

  return {
    isSuperAdmin: false,
    permissions: resolved,
    allAllowed: false
  };
}

async function hasPermission(user, permissionKey) {
  if (!user) return false;
  
  // Check user status if available
  if (user.status && user.status !== 'ACTIVE') return false;

  const resolution = await resolvePermissions(user);
  if (resolution.allAllowed) return true;

  const perm = resolution.permissions[permissionKey];
  return perm ? perm.allowed : false;
}

module.exports = {
  resolvePermissions,
  hasPermission
};
