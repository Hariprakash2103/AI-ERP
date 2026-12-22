const { hasPermission } = require('../utils/permissionResolver');
const auditService = require('../services/audit.service');
const { getClientIp } = require('../utils/clientIp');

function authorizePermission(permissionKey) {
  return async (req, res, next) => {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Unauthenticated' });
      }

      const isAllowed = await hasPermission(req.user, permissionKey);
      
      if (!isAllowed) {
        // Log forbidden attempt in append-only AuditLog
        await auditService.log({
          actorUserId: req.user._id,
          actorName: req.user.username,
          action: 'FORBIDDEN_ACCESS_ATTEMPT',
          module: 'SECURITY',
          description: `Unauthorized attempt to access API endpoint requiring permission: ${permissionKey}`,
          status: 'FAILED',
          severity: 'HIGH',
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent']
        });

        return res.status(403).json({ message: `Forbidden: Missing required permission [${permissionKey}]` });
      }

      next();
    } catch (err) {
      console.error(`[RBAC Middleware] Error checking permission ${permissionKey}:`, err);
      res.status(500).json({ error: 'Internal Authorization Server Error' });
    }
  };
}

module.exports = authorizePermission;
