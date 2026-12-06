import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../db/store.js';
import { requireAuth } from '../middleware/auth.js';
import { addNotification } from '../socket/index.js';

export function createWalletRouter(io) {
  const router = Router();

  router.get('/', requireAuth, (req, res) => {
    const user = req.authUser;
    res.json({
      balancePkr: user.walletBalance,
      transactions: db.getWalletTransactions(user.id),
    });
  });

  router.post('/topup', requireAuth, (req, res) => {
    const user = req.authUser;
    const amount = Number(req.body?.amountPkr);
    if (!Number.isFinite(amount) || amount < 100 || amount > 100000) {
      return res.status(400).json({ message: 'Top-up amount must be between PKR 100 and PKR 100,000.' });
    }

    user.walletBalance += amount;
    const txn = db.prependWalletTransaction(user.id, {
      id: `txn-${crypto.randomUUID().slice(0, 8)}`,
      type: 'topup',
      amountPkr: amount,
      description: 'Simulated Sahulat Wallet Top-Up',
      createdAt: new Date().toISOString(),
    });
    db.syncUser(user);

    addNotification(io, user.id, {
      title: 'Wallet Topped Up',
      message: `PKR ${amount.toLocaleString()} added to your Sahulat Wallet.`,
      type: 'payment',
    });

    return res.json({
      balancePkr: user.walletBalance,
      transaction: txn,
    });
  });

  router.post('/pay', requireAuth, (req, res) => {
    const user = req.authUser;
    const idempotencyKey = req.header('Idempotency-Key')?.trim();
    if (!idempotencyKey || idempotencyKey.length < 8) {
      return res.status(400).json({ message: 'A unique Idempotency-Key header is required for wallet payments.' });
    }

    const compositeKey = `${user.id}:${idempotencyKey}`;
    const existingIdempotent = db.getIdempotencyRecord(compositeKey);
    if (existingIdempotent) {
      return res.status(200).json({
        duplicate: true,
        message: 'Duplicate payment prevented via Idempotency-Key. Original receipt returned.',
        booking: existingIdempotent.booking,
        balancePkr: user.walletBalance,
      });
    }

    const { bookingId } = req.body ?? {};
    const booking = db.getBookings().find((b) => b.id === bookingId);
    if (!booking) {
      return res.status(404).json({ message: 'Booking not found.' });
    }
    if (booking.customerId !== user.id && user.role !== 'admin') {
      return res.status(403).json({ message: 'You can only pay for your own bookings.' });
    }
    if (booking.paymentStatus === 'Paid') {
      return res.status(409).json({
        duplicate: true,
        message: 'This booking has already been paid.',
        booking,
        balancePkr: user.walletBalance,
      });
    }
    if (user.walletBalance < booking.pricePkr) {
      return res.status(400).json({
        message: `Insufficient wallet balance. Need PKR ${booking.pricePkr.toLocaleString()}, available PKR ${user.walletBalance.toLocaleString()}.`,
      });
    }

    user.walletBalance -= booking.pricePkr;
    const paidAt = new Date().toISOString();
    booking.paymentStatus = 'Paid';
    booking.updatedAt = paidAt;
    booking.receipt = {
      receiptNumber: `RCP-${booking.trackingNumber.replace('SH-', '')}`,
      trackingNumber: booking.trackingNumber,
      amountPaidPkr: booking.pricePkr,
      paymentStatus: 'Paid',
      paidAt,
      method: 'Sahulat Wallet',
      idempotencyKey,
    };

    db.prependWalletTransaction(user.id, {
      id: `txn-${crypto.randomUUID().slice(0, 8)}`,
      type: 'payment',
      amountPkr: booking.pricePkr,
      description: `Payment for ${booking.serviceTitle}`,
      trackingNumber: booking.trackingNumber,
      idempotencyKey,
      createdAt: paidAt,
    });

    db.setIdempotencyRecord(compositeKey, {
      key: idempotencyKey,
      userId: user.id,
      booking,
      walletBalance: user.walletBalance,
      createdAt: paidAt,
    });
    db.syncUser(user);
    db.syncBooking(booking);

    io.to(`user:${booking.customerId}`).emit('booking:status_updated', booking);
    addNotification(io, user.id, {
      title: `Payment Receipt ${booking.receipt.receiptNumber}`,
      message: `PKR ${booking.pricePkr.toLocaleString()} paid via Sahulat Wallet for ${booking.trackingNumber}.`,
      type: 'payment',
      trackingNumber: booking.trackingNumber,
    });

    return res.status(200).json({
      duplicate: false,
      message: 'Payment successful via Sahulat Wallet.',
      booking,
      balancePkr: user.walletBalance,
    });
  });

  return router;
}
