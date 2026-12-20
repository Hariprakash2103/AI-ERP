const AuditLog = require('../models/auditLog.model');
const sseService = require('./sse.service');

function parseUserAgent(ua = '') {
  let browser = 'Unknown';
  let os = 'Unknown';
  let device = 'Desktop';

  const uaLower = ua.toLowerCase();

  // Browser detection
  if (uaLower.includes('firefox')) browser = 'Firefox';
  else if (uaLower.includes('chrome') && !uaLower.includes('chromium')) browser = 'Chrome';
  else if (uaLower.includes('safari') && !uaLower.includes('chrome')) browser = 'Safari';
  else if (uaLower.includes('edge')) browser = 'Edge';

  // OS detection
  if (uaLower.includes('windows')) os = 'Windows';
  else if (uaLower.includes('macintosh') || uaLower.includes('mac os')) os = 'macOS';
  else if (uaLower.includes('linux')) os = 'Linux';
  else if (uaLower.includes('iphone') || uaLower.includes('ipad')) os = 'iOS';
  else if (uaLower.includes('android')) os = 'Android';

  // Device detection
  if (uaLower.includes('mobi') || uaLower.includes('iphone') || uaLower.includes('android')) {
    device = 'Mobile';
  } else if (uaLower.includes('ipad') || uaLower.includes('tablet')) {
    device = 'Tablet';
  }

  return { browser, operatingSystem: os, device };
}

async function log(data) {
  try {
    const { browser, operatingSystem, device } = parseUserAgent(data.userAgent || '');
    
    // Create new audit log document
    const auditRecord = new AuditLog({
      actorUserId: data.actorUserId,
      actorName: data.actorName,
      action: data.action,
      module: data.module,
      resourceType: data.resourceType,
      resourceId: data.resourceId,
      resourceName: data.resourceName,
      targetUserId: data.targetUserId,
      description: data.description,
      oldValues: data.oldValues,
      newValues: data.newValues,
      changedFields: data.changedFields || [],
      status: data.status || 'SUCCESS',
      severity: data.severity || 'INFO',
      ipAddress: data.ipAddress,
      userAgent: data.userAgent,
      browser,
      operatingSystem,
      device,
      requestId: data.requestId
    });

    const saved = await auditRecord.save();
    
    // Broadcast real-time activity event via SSE
    sseService.broadcast(saved);

    return saved;
  } catch (err) {
    console.error('[AuditService] Failed to log activity:', err);
  }
}

module.exports = {
  log
};
