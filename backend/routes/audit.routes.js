const express = require('express');
const router = express.Router();
const AuditLog = require('../models/auditLog.model');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// GET PAGINATED & FILTERED AUDIT LOGS
router.get('/', auth, authorizePermission('audit.view'), async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const { actorName, action, module: mod, severity, status, startDate, endDate } = req.query;

    const filter = {};

    if (typeof actorName === 'string' && actorName.trim()) {
      filter.actorName = { $regex: escapeRegex(actorName.trim()), $options: 'i' };
    }
    if (typeof action === 'string' && action.trim()) {
      filter.action = action.trim();
    }
    if (typeof mod === 'string' && mod.trim()) {
      filter.module = mod.trim();
    }
    if (typeof severity === 'string' && severity.trim()) {
      filter.severity = severity.trim();
    }
    if (typeof status === 'string' && status.trim()) {
      filter.status = status.trim();
    }
    
    // Date Range filtering (validate dates to avoid Invalid Date queries)
    if (startDate || endDate) {
      const range = {};
      if (startDate) {
        const start = new Date(startDate);
        if (isNaN(start.getTime())) return res.status(400).json({ error: 'Invalid startDate' });
        range.$gte = start;
      }
      if (endDate) {
        const end = new Date(endDate);
        if (isNaN(end.getTime())) return res.status(400).json({ error: 'Invalid endDate' });
        end.setHours(23, 59, 59, 999);
        range.$lte = end;
      }
      filter.timestamp = range;
    }

    const total = await AuditLog.countDocuments(filter);
    const logs = await AuditLog.find(filter)
      .sort({ timestamp: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('actorUserId', 'username email');

    res.json({ total, logs, page, limit });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
