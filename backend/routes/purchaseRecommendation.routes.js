const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const PurchaseRecommendation = require('../models/purchaseRecommendation.model');
const { approveRecommendation, rejectRecommendation } = require('../services/mrp/recommendation.service');
const { getClientIp } = require('../utils/clientIp');

function getReqMeta(req) {
  return {
    ipAddress: getClientIp(req),
    userAgent: req.headers['user-agent']
  };
}

// GET /api/purchase-recommendations
router.get('/', auth, authorizePermission('purchaseRecommendation.view'), async (req, res) => {
  try {
    const { status, workflowStatus, productId, supplierId } = req.query;
    const filter = {};
    if (status) filter.status = status;
    if (workflowStatus) filter.workflowStatus = workflowStatus;
    if (productId && mongoose.Types.ObjectId.isValid(productId)) filter.productId = productId;
    if (supplierId && mongoose.Types.ObjectId.isValid(supplierId)) filter.supplierId = supplierId;

    const list = await PurchaseRecommendation.find(filter)
      .populate('productId', 'itemName category code qty minQty unit rate purchasePrice')
      .populate('supplierId', 'name contact leadTimeDays')
      .populate('purchaseOrderId', 'invoiceNumber orderStatus totalValue expectedDeliveryDate')
      .populate('reviewedBy', 'username name')
      .sort({ createdAt: -1 })
      .lean();

    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/purchase-recommendations/:id/approve
router.post('/:id/approve', auth, authorizePermission('purchaseRecommendation.approve'), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid recommendation ID' });
    }
    const { approvedQuantity, createPurchaseOrder = true, supplierId, reviewNotes } = req.body || {};

    const result = await approveRecommendation({
      id: req.params.id,
      userId: req.user._id,
      username: req.user.username,
      approvedQuantity,
      createPurchaseOrder,
      supplierId,
      reviewNotes,
      reqMeta: getReqMeta(req)
    });

    res.json(result);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

// POST /api/purchase-recommendations/:id/reject
router.post('/:id/reject', auth, authorizePermission('purchaseRecommendation.approve'), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid recommendation ID' });
    }
    const { reviewNotes } = req.body || {};
    const rec = await rejectRecommendation({
      id: req.params.id,
      userId: req.user._id,
      username: req.user.username,
      reviewNotes,
      reqMeta: getReqMeta(req)
    });
    res.json(rec);
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message });
  }
});

module.exports = router;
