const Permission = require('../models/permission.model');
const Role = require('../models/role.model');
const { SYSTEM_PERMISSIONS } = require('./rbacSeeder');

const AI_PERMISSION_PREFIXES = ['forecast.', 'mrp.', 'purchaseRecommendation.', 'sustainability.', 'settings.'];

const ROLE_PERMISSION_GRANTS = {
  SUPER_ADMIN: SYSTEM_PERMISSIONS.filter(p => AI_PERMISSION_PREFIXES.some(pre => p.key.startsWith(pre))).map(p => p.key),
  ADMIN: SYSTEM_PERMISSIONS.filter(p => AI_PERMISSION_PREFIXES.some(pre => p.key.startsWith(pre))).map(p => p.key),
  MANAGER: SYSTEM_PERMISSIONS.filter(p => ['forecast.', 'mrp.', 'purchaseRecommendation.', 'sustainability.'].some(pre => p.key.startsWith(pre))).map(p => p.key),
  INVENTORY_MANAGER: [
    'forecast.view', 'forecast.train', 'forecast.run', 'forecast.evaluate',
    'mrp.view', 'mrp.calculate',
    'purchaseRecommendation.view', 'purchaseRecommendation.create',
    'sustainability.view'
  ],
  ACCOUNTANT: ['mrp.view', 'sustainability.view', 'purchaseRecommendation.view'],
  AUDITOR: ['forecast.view', 'forecast.evaluate', 'mrp.view', 'purchaseRecommendation.view', 'sustainability.view']
};

/**
 * Idempotently syncs AI/MRP permissions into the Permission collection and
 * appends missing AI/MRP keys to existing default system roles without
 * modifying any user accounts, passwords, or custom role overrides.
 */
async function syncAiRbacPermissions() {
  try {
    const aiPerms = SYSTEM_PERMISSIONS.filter(p => AI_PERMISSION_PREFIXES.some(pre => p.key.startsWith(pre)));
    for (const p of aiPerms) {
      await Permission.findOneAndUpdate(
        { key: p.key },
        p,
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }

    for (const [roleCode, keys] of Object.entries(ROLE_PERMISSION_GRANTS)) {
      await Role.updateOne(
        { code: roleCode },
        { $addToSet: { permissions: { $each: keys } } }
      );
    }
  } catch (err) {
    console.error('[AI RBAC Sync] Failed to sync AI/MRP permissions:', err.message);
  }
}

module.exports = { syncAiRbacPermissions };
