const express = require('express');
const router = express.Router();
const AuditLog = require('../models/auditLog.model');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');

// GET PAGINATED & FILTERED AUDIT LOGS
router.get('/', auth, authorizePermission('audit.view'), async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 15;
    const { actorName, action, module: mod, severity, status, startDate, endDate } = req.query;

    const filter = {};

    if (actorName) {
      filter.actorName = { $regex: actorName, $options: 'i' };
    }
    if (action) {
      filter.action = action;
    }
    if (mod) {
      filter.module = mod;
    }
    if (severity) {
      filter.severity = severity;
    }
    if (status) {
      filter.status = status;
    }
    
    // Date Range filtering
    if (startDate || endDate) {
      filter.timestamp = {};
      if (startDate) {
        filter.timestamp.$gte = new Date(startDate);
      }
      if (endDate) {
        // Set to end of the day
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        filter.timestamp.$lte = end;
      }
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
