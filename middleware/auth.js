import { isAllowedOrigin } from '../config/env.js';
import { db } from '../db/store.js';
import { verifyJwt } from '../utils/crypto.js';

export function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ message: 'Unauthorized: Bearer token missing.' });
  }
  const payload = verifyJwt(token);
  if (!payload) {
    return res.status(401).json({ message: 'Session expired or invalid token.' });
  }
  const found = db.findUserById(payload.sub);
  if (!found) {
    return res.status(401).json({ message: 'Account not found.' });
  }
  if (found.status === 'block') {
    return res.status(403).json({ message: 'Your account is blocked!' });
  }
  req.authUser = found;
  next();
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.authUser || !allowedRoles.includes(req.authUser.role)) {
      return res.status(403).json({ message: 'Forbidden: insufficient role permissions.' });
    }
    next();
  };
}

export function verifySameOrigin(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) return next();

  const host = req.headers['x-forwarded-host'] || req.headers.host;
  try {
    const originHost = new URL(origin).host;
    const expectedHost = Array.isArray(host) ? host[0] : host;
    if (originHost === expectedHost || isAllowedOrigin(origin)) {
      return next();
    }
  } catch {
    return res.status(403).json({ message: 'Invalid origin.' });
  }
  return res.status(403).json({ message: 'Origin mismatch.' });
}
