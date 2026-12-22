const crypto = require('crypto');
const Session = require('../models/session.model');
const { getClientIp } = require('../utils/clientIp');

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

async function createSession(userId, req) {
  const sid = crypto.randomBytes(32).toString('hex');
  const ua = req.headers['user-agent'] || '';
  const { browser, operatingSystem, device } = parseUserAgent(ua);
  const ipAddress = getClientIp(req);

  const session = new Session({
    sid,
    userId,
    device,
    browser,
    operatingSystem,
    ipAddress,
    status: 'ACTIVE'
  });

  await session.save();
  return sid;
}

async function revokeSession(sid) {
  await Session.findOneAndUpdate({ sid }, { status: 'REVOKED' });
}

async function revokeAllSessions(userId) {
  await Session.updateMany({ userId, status: 'ACTIVE' }, { status: 'REVOKED' });
}

async function isSessionActive(sid) {
  const session = await Session.findOne({ sid });
  return session && session.status === 'ACTIVE';
}

async function touchSession(sid) {
  await Session.findOneAndUpdate({ sid, status: 'ACTIVE' }, { lastActiveTime: new Date() });
}

module.exports = {
  createSession,
  revokeSession,
  revokeAllSessions,
  isSessionActive,
  touchSession
};
