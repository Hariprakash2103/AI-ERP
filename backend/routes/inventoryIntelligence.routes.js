const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const Notification = require('../models/notification.model');
const { evaluateInventoryIntelligence } = require('../services/mrp/mrp.service');

// GET /api/inventory/stockout-risk
router.get('/stockout-risk', auth, authorizePermission('mrp.view'), async (req, res) => {
  try {
    const { policy, items } = await evaluateInventoryIntelligence();
    const riskOrder = { HIGH_RISK: 0, MEDIUM_RISK: 1, LOW_RISK: 2, UNKNOWN: 3 };
    const sorted = [...items].sort((a, b) => (riskOrder[a.stockoutRisk] ?? 9) - (riskOrder[b.stockoutRisk] ?? 9));

    res.json({
      policy,
      summary: {
        highRisk: sorted.filter(i => i.stockoutRisk === 'HIGH_RISK').length,
        mediumRisk: sorted.filter(i => i.stockoutRisk === 'MEDIUM_RISK').length,
        lowRisk: sorted.filter(i => i.stockoutRisk === 'LOW_RISK').length,
        unknown: sorted.filter(i => i.stockoutRisk === 'UNKNOWN').length
      },
      items: sorted
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/inventory/overstock
router.get('/overstock', auth, authorizePermission('mrp.view'), async (req, res) => {
  try {
    const { policy, items } = await evaluateInventoryIntelligence();
    const overstocked = items.filter(i => i.isOverstock);
    const totalExcessValue = Number(overstocked.reduce((s, i) => s + (i.estimatedExcessValue || 0), 0).toFixed(2));
    const totalExcessQty = Number(overstocked.reduce((s, i) => s + (i.excessQuantity || 0), 0).toFixed(2));

    res.json({
      policy: {
        overstockMultiplier: policy.overstockMultiplier,
        overstockMinExcessUnits: policy.overstockMinExcessUnits
      },
      summary: {
        overstockCount: overstocked.length,
        totalExcessQty,
        totalExcessValue
      },
      items: overstocked,
      allItems: items
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/inventory/dead-stock
router.get('/dead-stock', auth, authorizePermission('mrp.view'), async (req, res) => {
  try {
    const thresholdOverride = req.query.days ? { deadStockDaysThreshold: Math.max(1, Number(req.query.days)) } : null;
    const { policy, items } = await evaluateInventoryIntelligence({ policyOverride: thresholdOverride });
    const deadStock = items.filter(i => i.isDeadStock);
    const slowMoving = items.filter(i => i.isSlowMoving);

    res.json({
      deadStockDaysThreshold: policy.deadStockDaysThreshold,
      summary: {
        deadStockCount: deadStock.length,
        slowMovingCount: slowMoving.length,
        deadStockValue: Number(deadStock.reduce((s, i) => s + (i.stockValue || 0), 0).toFixed(2)),
        slowMovingValue: Number(slowMoving.reduce((s, i) => s + (i.stockValue || 0), 0).toFixed(2))
      },
      items: deadStock,
      slowMovingItems: slowMoving
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/inventory/sustainability
router.get('/sustainability', auth, authorizePermission('sustainability.view'), async (req, res) => {
  try {
    const { policy, items } = await evaluateInventoryIntelligence();

    const totalPurchasedQty = items.reduce((s, i) => s + (i.purchasedQty || 0), 0);
    const totalUsedQty = items.reduce((s, i) => s + (i.usedQty || 0), 0);
    const totalWastedQty = items.reduce((s, i) => s + (i.wastedQty || 0), 0);
    const overallWastageRate = totalPurchasedQty > 0
      ? Number(((totalWastedQty / totalPurchasedQty) * 100).toFixed(2))
      : 0;

    const deadStockItems = items.filter(i => i.isDeadStock);
    const slowMovingItems = items.filter(i => i.isSlowMoving);
    const overstockItems = items.filter(i => i.isOverstock);

    const excessInventoryValue = Number(
      (overstockItems.reduce((s, i) => s + (i.estimatedExcessValue || 0), 0) +
       deadStockItems.reduce((s, i) => s + (i.stockValue || 0), 0)).toFixed(2)
    );

    res.json({
      policy,
      summary: {
        totalPurchasedQty,
        totalUsedQty,
        totalWastedQty,
        overallWastageRate,
        deadStockCount: deadStockItems.length,
        deadStockValue: Number(deadStockItems.reduce((s, i) => s + (i.stockValue || 0), 0).toFixed(2)),
        slowMovingCount: slowMovingItems.length,
        overstockCount: overstockItems.length,
        overstockExcessValue: Number(overstockItems.reduce((s, i) => s + (i.estimatedExcessValue || 0), 0).toFixed(2)),
        excessInventoryValue
      },
      items
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/inventory/notifications — Intelligent low-stock & MRP alert history
router.get('/notifications', auth, authorizePermission('inventory.view'), async (req, res) => {
  try {
    const notifications = await Notification.find({})
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    const unreadCount = await Notification.countDocuments({ isRead: false });
    res.json({ unreadCount, notifications });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/notifications/:id/read', auth, authorizePermission('inventory.view'), async (req, res) => {
  try {
    const updated = await Notification.findByIdAndUpdate(req.params.id, { isRead: true }, { new: true });
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
