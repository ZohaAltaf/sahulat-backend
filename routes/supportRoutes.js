import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../db/store.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createSupportRouter() {
  const router = Router();

  router.get('/', requireAuth, requireRole('admin'), (_req, res) => {
    res.json({ tickets: db.getSupportTickets() });
  });

  router.post('/', (req, res) => {
    const { name, email, topic, trackingNumber, message } = req.body ?? {};
    if (
      typeof name !== 'string' ||
      typeof email !== 'string' ||
      typeof message !== 'string' ||
      name.trim().length < 2 ||
      !email.includes('@') ||
      message.trim().length < 10
    ) {
      return res.status(400).json({ message: 'Please provide valid name, email, and inquiry details.' });
    }
    const ticket = db.addSupportTicket({
      id: `sup-${crypto.randomUUID().slice(0, 8)}`,
      ticketNumber: `SUP-2026-${String(crypto.randomInt(1000, 9999))}`,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      topic: typeof topic === 'string' && topic.trim() ? topic.trim() : 'Booking Assistance',
      trackingNumber: typeof trackingNumber === 'string' ? trackingNumber.trim().toUpperCase() : '',
      message: message.trim(),
      createdAt: new Date().toISOString(),
    });
    return res.status(201).json({ ticket });
  });

  return router;
}
