/**
 * Extracts the normalized client IP strictly from Express's trusted `req.ip`
 * (configured via `app.set('trust proxy', ...)`).
 *
 * SECURITY: Never falls back to raw `req.headers['x-forwarded-for']`, which
 * any client can spoof to forge the IP recorded in security audit logs.
 */
function getClientIp(req) {
  if (!req) return 'unknown';
  const raw = req.ip || req.socket?.remoteAddress || req.connection?.remoteAddress || '';
  const ip = String(raw).trim();
  if (!ip) return 'unknown';
  // Normalize IPv4-mapped IPv6 addresses (e.g. ::ffff:203.0.113.5 -> 203.0.113.5)
  return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
}

/**
 * Parses `TRUST_PROXY` env var for Express `app.set('trust proxy', ...)`.
 * Defaults to `1` (single reverse-proxy hop, e.g. Render) in production,
 * and `false` (direct connection, ignore forwarded headers) in development.
 */
function parseTrustProxy(envValue, nodeEnv) {
  if (envValue === undefined || envValue === null || String(envValue).trim() === '') {
    return nodeEnv === 'production' ? 1 : false;
  }
  const v = String(envValue).trim().toLowerCase();
  if (v === 'false' || v === '0') return false;
  if (v === 'true') return true;
  if (/^\d+$/.test(v)) return Number(v);
  return String(envValue).trim();
}

module.exports = {
  getClientIp,
  parseTrustProxy
};
