const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const PlanningPolicy = require('../models/planningPolicy.model');
const auditService = require('../services/audit.service');
const { evaluateInventoryIntelligence, getPlanningPolicy } = require('../services/mrp/mrp.service');
const { calculateAndSaveMrp } = require('../services/mrp/recommendation.service');
const { getClientIp } = require('../utils/clientIp');

function getReqMeta(req) {
  return {
    ipAddress: getClientIp(req),
    userAgent: req.headers['user-agent']
  };
}

// GET /api/mrp — Live MRP matrix with filtering by category, supplierId, status, risk, search
router.get('/', auth, authorizePermission('mrp.view'), async (req, res) => {
  try {
    const { category, supplierId, status, risk, search } = req.query;
    const { policy, items } = await evaluateInventoryIntelligence();

    let filtered = items;
    if (category) filtered = filtered.filter(i => i.category === category);
    if (supplierId) filtered = filtered.filter(i => i.supplierId === supplierId);
    if (status) filtered = filtered.filter(i => i.status === status);
    if (risk) filtered = filtered.filter(i => i.stockoutRisk === risk);
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(i =>
        i.itemName?.toLowerCase().includes(q) ||
        i.code?.toLowerCase().includes(q) ||
        i.supplierName?.toLowerCase().includes(q)
      );
    }

    const summary = {
      totalProducts: items.length,
      urgentReorder: items.filter(i => i.status === 'URGENT_REORDER').length,
      reorderRequired: items.filter(i => i.status === 'REORDER_REQUIRED').length,
      monitor: items.filter(i => i.status === 'MONITOR').length,
      sufficientStock: items.filter(i => i.status === 'SUFFICIENT_STOCK').length,
      insufficientData: items.filter(i => i.status === 'INSUFFICIENT_DATA').length,
      highRiskCount: items.filter(i => i.stockoutRisk === 'HIGH_RISK').length,
      totalRecommendedSpend: Number(items.reduce((s, i) => s + (i.estimatedOrderValue || 0), 0).toFixed(2))
    };

    res.json({ policy, summary, items: filtered });
  } catch (err) {
    console.error('[MRP API] GET / error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/mrp/calculate — Run MRP calculation, save PurchaseRecommendations & trigger alerts
router.post('/calculate', auth, authorizePermission('mrp.calculate'), async (req, res) => {
  try {
    const triggerAlerts = req.body?.triggerAlerts !== false;
    const result = await calculateAndSaveMrp({
      userId: req.user._id,
      username: req.user.username,
      triggerAlerts,
      reqMeta: getReqMeta(req)
    });

    res.json({
      message: `MRP calculated for ${result.items.length} product(s)`,
      policy: result.policy,
      items: result.items,
      recommendationsCount: result.recommendations.length
    });
  } catch (err) {
    console.error('[MRP API] POST /calculate error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/mrp/policy — Get configurable MRP & sustainability thresholds
router.get('/policy', auth, authorizePermission('mrp.view'), async (req, res) => {
  try {
    const policy = await getPlanningPolicy();
    res.json(policy);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/mrp/policy — Update configurable MRP & sustainability thresholds
router.put('/policy', auth, authorizePermission('mrp.calculate'), async (req, res) => {
  try {
    const allowed = [
      'planningHorizonDays',
      'deadStockDaysThreshold',
      'overstockMultiplier',
      'overstockMinExcessUnits',
      'serviceLevelZ',
      'allowFallbackDefaultLeadTime',
      'defaultLeadTimeDays',
      'lowStockAlertCooldownHours',
      'alertRecipientEmail'
    ];
    const update = { updatedBy: req.user._id };
    for (const k of allowed) {
      if (req.body[k] !== undefined) update[k] = req.body[k];
    }

    const updated = await PlanningPolicy.findOneAndUpdate(
      { key: 'DEFAULT' },
      update,
      { upsert: true, new: true, runValidators: true }
    );

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'PLANNING_POLICY_UPDATED',
      module: 'MRP',
      resourceType: 'PlanningPolicy',
      resourceId: String(updated._id),
      description: 'Updated MRP and sustainability planning thresholds.',
      newValues: update,
      ...getReqMeta(req)
    });

    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
