const jwt = require('jsonwebtoken');
const sessionService = require('../services/session.service');
require('dotenv').config();

async function authMiddleware(req, res, next) {
  const token = req.header('Authorization')?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ message: 'Unauthorized: No token provided' });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // If token is bound to a tracked session, verify it has not been revoked
    if (decoded.sid) {
      const active = await sessionService.isSessionActive(decoded.sid);
      if (!active) {
        return res.status(401).json({ message: 'Session has been revoked. Please log in again.' });
      }
      sessionService.touchSession(decoded.sid).catch(() => {});
    }

    req.user = {
      ...decoded,
      _id: decoded._id || decoded.id,
      id: decoded.id || decoded._id
    };
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
}

module.exports = authMiddleware;
