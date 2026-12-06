import crypto from 'node:crypto';
import { Router } from 'express';
import { env } from '../config/env.js';
import { db } from '../db/store.js';
import { requireAuth, verifySameOrigin } from '../middleware/auth.js';
import { addNotification } from '../socket/index.js';
import {
  clearSessionCookie,
  hashSecret,
  parseCookies,
  sanitizeUser,
  setSessionCookie,
  signJwt,
  verifyJwt,
  verifySecret,
} from '../utils/crypto.js';

export function createAuthRouter(io) {
  const router = Router();

  router.get('/admin-setup-status', (_req, res) => {
    res.json({
      adminSetupNeeded: db.isAdminSetupNeeded(),
      envCodeConfigured: Boolean(env.adminInviteCode),
    });
  });

  router.post('/register', (req, res) => {
    const { name, email, password, role, city, area, phone, adminInviteCode } = req.body ?? {};
    if (
      typeof name !== 'string' ||
      typeof email !== 'string' ||
      typeof password !== 'string' ||
      !['customer', 'provider', 'admin'].includes(role)
    ) {
      return res.status(400).json({ message: 'Invalid registration details provided.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail.includes('@') || password.length < 6 || name.trim().length < 2) {
      return res.status(400).json({ message: 'Please provide valid name, email, and 6+ character password.' });
    }

    if (db.findUserByEmail(normalizedEmail)) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }

    if (role === 'admin') {
      const submittedCode = typeof adminInviteCode === 'string' ? adminInviteCode.trim() : '';
      const claimedHash = db.getClaimedAdminInviteHash();

      if (env.adminInviteCode) {
        if (!submittedCode || submittedCode !== env.adminInviteCode) {
          return res.status(403).json({ message: 'Invalid Admin Invite Code.' });
        }
      } else if (claimedHash) {
        if (!submittedCode || !verifySecret(submittedCode, claimedHash)) {
          return res.status(403).json({ message: 'Invalid Admin Invite Code.' });
        }
      } else {
        if (!submittedCode || submittedCode.length < 6) {
          return res
            .status(400)
            .json({ message: 'Please set an Admin Invite Code (6+ characters) for initial setup.' });
        }
        db.setClaimedAdminInviteHash(hashSecret(submittedCode));
      }
    }

    const id = `usr-${crypto.randomUUID().slice(0, 8)}`;
    const newUser = {
      id,
      name: name.trim(),
      email: normalizedEmail,
      role,
      city: typeof city === 'string' && city.trim() ? city.trim() : 'Lahore',
      area: typeof area === 'string' && area.trim() ? area.trim() : 'Gulberg III',
      phone: typeof phone === 'string' && phone.trim() ? phone.trim() : '+92 300 0000000',
      walletBalance: role === 'customer' ? 5000 : 0,
      providerStatus: role === 'provider' ? 'Pending' : undefined,
      verified: role === 'provider' ? false : undefined,
      passwordHash: hashSecret(password),
      createdAt: new Date().toISOString(),
    };

    db.addUser(newUser);

    if (role === 'customer') {
      db.prependWalletTransaction(id, {
        id: `txn-${crypto.randomUUID().slice(0, 8)}`,
        type: 'topup',
        amountPkr: 5000,
        description: 'Welcome Sahulat Wallet credit',
        createdAt: new Date().toISOString(),
      });
    }

    addNotification(io, id, {
      title: 'Welcome to Sahulat',
      message:
        role === 'provider'
          ? 'Submit your CNIC and trade certificate in Verification to earn the Verified badge.'
          : role === 'admin'
            ? 'Admin workspace unlocked. Review pending providers and live operations.'
            : 'Your Sahulat Wallet is active with PKR 5,000 starter balance.',
      type: 'system',
    });

    const token = signJwt({
      sub: newUser.id,
      role: newUser.role,
      email: newUser.email,
      name: newUser.name,
    });
    setSessionCookie(req, res, token);

    return res.status(201).json({
      token,
      user: sanitizeUser(newUser),
    });
  });

  router.post('/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ message: 'Email and password are required.' });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const matchedUser = db.findUserByEmail(normalizedEmail);
    if (!matchedUser || !verifySecret(password, matchedUser.passwordHash)) {
      return res.status(401).json({ message: 'Invalid email or password.' });
    }

    const token = signJwt({
      sub: matchedUser.id,
      role: matchedUser.role,
      email: matchedUser.email,
      name: matchedUser.name,
    });
    setSessionCookie(req, res, token);

    return res.json({
      token,
      user: sanitizeUser(matchedUser),
    });
  });

  router.get('/session', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies.sahulat_session;
    if (!cookieToken) {
      return res.json({ authenticated: false, user: null, token: null });
    }
    const payload = verifyJwt(cookieToken);
    if (!payload) {
      return res.json({ authenticated: false, user: null, token: null });
    }
    const found = db.findUserById(payload.sub);
    if (!found) {
      return res.json({ authenticated: false, user: null, token: null });
    }
    const freshToken = signJwt({
      sub: found.id,
      role: found.role,
      email: found.email,
      name: found.name,
    });
    return res.json({
      authenticated: true,
      token: freshToken,
      user: sanitizeUser(found),
    });
  });

  router.post('/logout', verifySameOrigin, (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: sanitizeUser(req.authUser) });
  });

  router.patch('/me', requireAuth, (req, res) => {
    const { name, phone, city, area } = req.body ?? {};
    const updated = db.updateUser(req.authUser.id, (u) => {
      if (typeof name === 'string' && name.trim().length >= 2) u.name = name.trim();
      if (typeof phone === 'string' && phone.trim().length >= 6) u.phone = phone.trim();
      if (typeof city === 'string' && city.trim()) u.city = city.trim();
      if (typeof area === 'string' && area.trim()) u.area = area.trim();
    });
    return res.json({ user: sanitizeUser(updated) });
  });

  return router;
}
