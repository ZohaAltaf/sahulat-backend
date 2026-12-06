import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { env } from '../config/env.js';
import { db } from '../db/store.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { uploadVerificationDocs } from '../middleware/upload.js';
import { addNotification } from '../socket/index.js';

export function createProviderRouter(io) {
  const router = Router();

  router.get('/onboarding', requireAuth, requireRole('provider', 'admin'), (req, res) => {
    const user = req.authUser;
    const mine = db.getProviderSubmissions().find((s) => s.providerId === user.id);
    res.json({ submission: mine || null, verificationStatus: user.providerStatus || 'Pending' });
  });

  router.get('/uploads/:filename', requireAuth, requireRole('provider', 'admin'), (req, res) => {
    const rawName = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9._-]+$/.test(rawName)) {
      return res.status(400).json({ message: 'Invalid filename.' });
    }

    if (req.authUser.role !== 'admin') {
      const mine = db.getProviderSubmissions().find((s) => s.providerId === req.authUser.id);
      if (!mine || (mine.cnicStoredName !== rawName && mine.certificateStoredName !== rawName)) {
        return res.status(403).json({ message: 'Access denied to this verification document.' });
      }
    }

    const baseDir = path.resolve(env.uploadDir);
    const resolved = path.resolve(baseDir, rawName);
    if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) {
      return res.status(404).json({ message: 'Uploaded document not found.' });
    }

    return res.sendFile(resolved);
  });

  router.post(
    '/onboarding',
    requireAuth,
    requireRole('provider'),
    uploadVerificationDocs.fields([
      { name: 'cnicDocument', maxCount: 1 },
      { name: 'certificateDocument', maxCount: 1 },
    ]),
    (req, res) => {
      const user = req.authUser;
      const { category, city, area, cnicNumber, experienceYears } = req.body ?? {};
      const files = req.files;
      const cnicFile = files?.cnicDocument?.[0];
      const certFile = files?.certificateDocument?.[0];

      if (!cnicFile || !certFile) {
        return res
          .status(400)
          .json({ message: 'Both CNIC document and trade/degree certificate files are required.' });
      }
      if (typeof cnicNumber !== 'string' || cnicNumber.trim().length < 10) {
        return res.status(400).json({ message: 'Please provide a valid CNIC number.' });
      }

      const validCategory = ['Home Services', 'Health Appointments', 'Bills', 'Tutoring'].includes(category)
        ? category
        : 'Home Services';

      const submission = {
        id: `sub-${crypto.randomUUID().slice(0, 8)}`,
        providerId: user.id,
        providerName: user.name,
        email: user.email,
        city: typeof city === 'string' && city.trim() ? city.trim() : user.city,
        area: typeof area === 'string' && area.trim() ? area.trim() : user.area,
        category: validCategory,
        cnicNumber: cnicNumber.trim(),
        experienceYears: Number(experienceYears) || 2,
        cnicFileName: cnicFile.originalname,
        cnicStoredName: cnicFile.filename,
        certificateFileName: certFile.originalname,
        certificateStoredName: certFile.filename,
        status: 'Pending',
        submittedAt: new Date().toISOString(),
      };

      db.upsertProviderSubmission(submission);

      user.providerStatus = 'Pending';
      user.verified = false;
      db.syncUser(user);

      io.to('role:admin').emit('provider:submission_new', submission);
      for (const u of db.getUsers()) {
        if (u.role === 'admin') {
          addNotification(io, u.id, {
            title: 'New Provider Verification Request',
            message: `${user.name} submitted verification documents (${validCategory}).`,
            type: 'verification',
          });
        }
      }

      return res.status(201).json({ submission });
    },
  );

  return router;
}
