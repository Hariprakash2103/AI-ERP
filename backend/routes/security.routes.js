const express = require('express');
const router = express.Router();
const User = require('../models/user.model');
const Session = require('../models/session.model');
const AuditLog = require('../models/auditLog.model');
const auth = require('../middleware/auth.middleware');
const authorizePermission = require('../middleware/rbac.middleware');
const sseService = require('../services/sse.service');
const auditService = require('../services/audit.service');
const { getClientIp } = require('../utils/clientIp');

// 1. LIVE EVENT STREAM (SSE)
router.get('/live-activity', auth, authorizePermission('security.view'), (req, res) => {
  sseService.registerClient(req, res);
});

// 2. SECURITY SUMMARY STATS
router.get('/summary', auth, authorizePermission('security.view'), async (req, res) => {
  try {
    const now = new Date();

    // Run aggregations and database counts in parallel
    const [
      successfulLogins,
      failedLogins,
      lockedCount,
      suspendedCount,
      activeSessions,
      revokedSessions,
      recentAlerts
    ] = await Promise.all([
      AuditLog.countDocuments({ action: 'LOGIN_SUCCESS' }),
      AuditLog.countDocuments({ action: 'LOGIN_FAILED' }),
      User.countDocuments({ $or: [{ status: 'LOCKED' }, { lockedUntil: { $gt: now } }] }),
      User.countDocuments({ status: 'SUSPENDED' }),
      Session.countDocuments({ status: 'ACTIVE' }),
      Session.countDocuments({ status: 'REVOKED' }),
      AuditLog.find({ action: { $in: ['FORBIDDEN_ACCESS_ATTEMPT', 'UNAUTHORIZED_ACCESS_ATTEMPT', 'USER_LOCKED'] } })
        .sort({ timestamp: -1 })
        .limit(6)
    ]);

    res.json({
      successfulLogins,
      failedLogins,
      lockedCount,
      suspendedCount,
      activeSessions,
      revokedSessions,
      recentAlerts
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. GET ALL ACTIVE SESSIONS
router.get('/sessions', auth, authorizePermission('security.view'), async (req, res) => {
  try {
    const sessions = await Session.find({ status: 'ACTIVE' }).sort({ lastActiveTime: -1 });
    
    const userIds = sessions.map(s => s.userId);
    const users = await User.find({ _id: { $in: userIds } }, 'username email name');
    
    const userMap = {};
    users.forEach(u => {
      userMap[String(u._id)] = u;
    });

    const populated = sessions.map(s => ({
      ...s.toObject(),
      user: userMap[String(s.userId)] || null
    }));

    res.json(populated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 4. REVOKE SESSION BY SID (requires security.manage, not read-only security.view)
router.post('/sessions/:sid/revoke', auth, authorizePermission('security.manage'), async (req, res) => {
  try {
    const session = await Session.findOne({ sid: req.params.sid });
    if (!session) return res.status(404).json({ error: 'Session not found' });

    session.status = 'REVOKED';
    await session.save();

    await auditService.log({
      actorUserId: req.user._id,
      actorName: req.user.username,
      action: 'SESSION_REVOKED',
      module: 'SECURITY',
      description: `Revoked active session ID: ${req.params.sid.substring(0, 8)}… via Security Panel`,
      ipAddress: getClientIp(req),
      userAgent: req.headers['user-agent']
    });

    res.json({ message: 'Session revoked successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
