import { Router } from 'express';
import { db } from '../db/store.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { addNotification } from '../socket/index.js';
import { sanitizeUser } from '../utils/crypto.js';

export function createAdminRouter(io) {
  const router = Router();

  router.get('/overview', requireAuth, requireRole('admin'), (_req, res) => {
    const statuses = ['Requested', 'Accepted', 'On the way', 'In Progress', 'Completed', 'Cancelled'];
    const categories = ['Home Services', 'Health Appointments', 'Bills', 'Tutoring'];

    const bookings = db.getBookings();
    const providers = db.getProviderSubmissions();

    const byStatus = statuses.map((status) => ({
      status,
      count: bookings.filter((b) => b.status === status).length,
    }));

    const byCategory = categories.map((category) => {
      const matched = bookings.filter((b) => b.category === category);
      return {
        category,
        count: matched.length,
        revenuePkr: matched.reduce((acc, b) => acc + (b.paymentStatus === 'Paid' ? b.pricePkr : 0), 0),
      };
    });

    const areaMap = new Map();
    for (const b of bookings) {
      const label = `${b.area}, ${b.city}`;
      areaMap.set(label, (areaMap.get(label) || 0) + 1);
    }
    const byArea = Array.from(areaMap.entries()).map(([area, count]) => ({ area, count }));

    const simulatedRevenuePkr = bookings
      .filter((b) => b.paymentStatus === 'Paid')
      .reduce((acc, b) => acc + b.pricePkr, 0);

    const safeUsers = db.getUsers().map(sanitizeUser);

    res.json({
      kpis: {
        totalBookings: bookings.length,
        activeBookings: bookings.filter((b) => !['Completed', 'Cancelled'].includes(b.status)).length,
        completedBookings: bookings.filter((b) => b.status === 'Completed').length,
        verifiedProviders: providers.filter((p) => p.status === 'Verified').length,
        pendingVerifications: providers.filter((p) => p.status === 'Pending').length,
        simulatedRevenuePkr,
      },
      byStatus,
      byCategory,
      byArea,
      bookings,
      users: safeUsers,
      providers,
      supportTickets: db.getSupportTickets(),
    });
  });

  router.patch('/providers/:submissionId/verify', requireAuth, requireRole('admin'), (req, res) => {
    const { status, reviewNote } = req.body ?? {};
    if (!['Verified', 'Rejected', 'Pending'].includes(status)) {
      return res.status(400).json({ message: 'Invalid verification status.' });
    }
    const submission = db.getProviderSubmissions().find((p) => p.id === req.params.submissionId);
    if (!submission) {
      return res.status(404).json({ message: 'Provider submission not found.' });
    }

    submission.status = status;
    submission.reviewNote = typeof reviewNote === 'string' ? reviewNote.trim() : undefined;
    db.syncProviderSubmission(submission);

    const providerUser = db.findUserById(submission.providerId);
    if (providerUser) {
      providerUser.providerStatus = submission.status;
      providerUser.verified = submission.status === 'Verified';
      db.syncUser(providerUser);
    }

    for (const srv of db.getServices()) {
      if (srv.provider.id === submission.providerId) {
        srv.provider.verified = submission.status === 'Verified';
        srv.provider.verificationStatus = submission.status;
        db.syncService(srv);
      }
    }

    for (const bk of db.getBookings()) {
      if (bk.providerId === submission.providerId) {
        bk.providerVerified = submission.status === 'Verified';
        db.syncBooking(bk);
      }
    }

    io.to(`user:${submission.providerId}`).emit('provider:verified', submission);
    io.emit('catalog:updated');

    if (providerUser) {
      addNotification(io, providerUser.id, {
        title: `Verification ${submission.status}`,
        message:
          submission.status === 'Verified'
            ? 'Congratulations! Your Sahulat Verified Provider badge is now live.'
            : `Verification status updated to ${submission.status}. ${submission.reviewNote || ''}`.trim(),
        type: 'verification',
      });
    }

    return res.json({ submission });
  });

  return router;
}
