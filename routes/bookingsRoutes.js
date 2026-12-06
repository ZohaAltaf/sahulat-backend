import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../db/store.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { addNotification } from '../socket/index.js';

const VALID_TRANSITIONS = {
  Requested: ['Accepted', 'Cancelled'],
  Accepted: ['On the way', 'In Progress', 'Cancelled'],
  'On the way': ['In Progress', 'Cancelled'],
  'In Progress': ['Completed'],
  Completed: [],
  Cancelled: [],
};

export function createBookingsRouter(io) {
  const router = Router();

  router.get('/track/:trackingNumber', (req, res) => {
    const trackingNumber = String(req.params.trackingNumber || '').toUpperCase().trim();
    const found = db.getBookings().find((b) => b.trackingNumber === trackingNumber);
    if (!found) {
      return res.status(404).json({ message: `No booking found with tracking number ${trackingNumber}.` });
    }
    return res.json({
      tracking: {
        trackingNumber: found.trackingNumber,
        serviceTitle: found.serviceTitle,
        category: found.category,
        city: found.city,
        area: found.area,
        providerName: found.providerName,
        providerVerified: found.providerVerified,
        status: found.status,
        paymentStatus: found.paymentStatus,
        pricePkr: found.pricePkr,
        scheduledFor: found.scheduledFor,
        statusHistory: found.statusHistory,
        updatedAt: found.updatedAt,
      },
    });
  });

  router.get('/', requireAuth, (req, res) => {
    const user = req.authUser;
    const all = db.getBookings();
    if (user.role === 'admin') {
      return res.json({ bookings: all });
    }
    if (user.role === 'provider') {
      const assigned = all.filter(
        (b) => b.providerId === user.id || b.providerId === 'prv-tariq' || b.status === 'Requested',
      );
      return res.json({ bookings: assigned });
    }
    const mine = all.filter((b) => b.customerId === user.id);
    return res.json({ bookings: mine });
  });

  router.get('/:id', requireAuth, (req, res) => {
    const user = req.authUser;
    const found = db.getBookings().find((b) => b.id === req.params.id || b.trackingNumber === req.params.id);
    if (!found) {
      return res.status(404).json({ message: 'Booking not found.' });
    }
    if (user.role === 'customer' && found.customerId !== user.id) {
      return res.status(403).json({ message: 'Access denied to this booking.' });
    }
    if (
      user.role === 'provider' &&
      found.providerId !== user.id &&
      found.providerId !== 'prv-tariq' &&
      found.status !== 'Requested'
    ) {
      return res.status(403).json({ message: 'Access denied to this booking.' });
    }
    return res.json({ booking: found });
  });

  router.post('/', requireAuth, requireRole('customer', 'admin'), (req, res) => {
    const user = req.authUser;
    const { serviceId, address, scheduledFor, notes, customerPhone } = req.body ?? {};
    const service = db.getServices().find((s) => s.id === serviceId);
    if (!service) {
      return res.status(404).json({ message: 'Selected service does not exist.' });
    }
    if (typeof address !== 'string' || address.trim().length < 6) {
      return res.status(400).json({ message: 'Please enter a complete street address.' });
    }

    const trackingNumber = db.nextTrackingNumber();
    const timestamp = new Date().toISOString();
    const newBooking = {
      id: `bk-${crypto.randomUUID().slice(0, 8)}`,
      trackingNumber,
      customerId: user.id,
      customerName: user.name,
      customerPhone:
        typeof customerPhone === 'string' && customerPhone.trim()
          ? customerPhone.trim()
          : user.phone || '+92 300 0000000',
      providerId: service.provider.id,
      providerName: service.provider.name,
      providerVerified: service.provider.verified,
      serviceId: service.id,
      serviceTitle: service.title,
      category: service.category,
      city: service.city,
      area: service.area,
      address: address.trim(),
      scheduledFor:
        typeof scheduledFor === 'string' && scheduledFor
          ? scheduledFor
          : new Date(Date.now() + 90 * 60_000).toISOString(),
      notes: typeof notes === 'string' ? notes.trim() : undefined,
      pricePkr: service.pricePkr,
      status: 'Requested',
      paymentStatus: 'Unpaid',
      statusHistory: [
        {
          status: 'Requested',
          timestamp,
          actorName: user.name,
          actorRole: user.role,
          note: `Booking created (${trackingNumber})`,
        },
      ],
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    db.addBooking(newBooking);

    addNotification(io, user.id, {
      title: `Booking ${trackingNumber} Requested`,
      message: `${service.title} has been assigned to ${service.provider.name}.`,
      type: 'booking_status',
      trackingNumber,
    });

    io.to('role:provider').emit('booking:new_job', newBooking);
    io.to('role:admin').emit('booking:new_job', newBooking);

    for (const u of db.getUsers()) {
      if (u.role === 'provider' || u.role === 'admin') {
        addNotification(io, u.id, {
          title: `New Job Alert (${trackingNumber})`,
          message: `${service.title} requested in ${service.area}, ${service.city}.`,
          type: 'new_job',
          trackingNumber,
        });
      }
    }

    return res.status(201).json({ booking: newBooking });
  });

  router.patch('/:id/status', requireAuth, requireRole('provider', 'admin'), (req, res) => {
    const user = req.authUser;
    const { status, note } = req.body ?? {};
    const booking = db.getBookings().find((b) => b.id === req.params.id);
    if (!booking) {
      return res.status(404).json({ message: 'Booking not found.' });
    }
    if (!VALID_TRANSITIONS[booking.status]?.includes(status)) {
      return res.status(400).json({
        message: `Cannot transition booking from "${booking.status}" to "${status}".`,
      });
    }

    const timestamp = new Date().toISOString();
    booking.status = status;
    booking.updatedAt = timestamp;
    booking.statusHistory.push({
      status,
      timestamp,
      actorName: user.name,
      actorRole: user.role,
      note: typeof note === 'string' && note.trim() ? note.trim() : undefined,
    });

    if (status === 'Completed' && booking.serviceId) {
      const srv = db.findServiceById(booking.serviceId);
      if (srv?.provider) {
        srv.provider.completedJobs = (srv.provider.completedJobs || 0) + 1;
        db.syncService(srv);
      }
    }
    db.syncBooking(booking);

    io.to(`user:${booking.customerId}`).emit('booking:status_updated', booking);
    io.to('role:provider').emit('booking:status_updated', booking);
    io.to('role:admin').emit('booking:status_updated', booking);
    io.to(`track:${booking.trackingNumber}`).emit('booking:status_updated', booking);

    addNotification(io, booking.customerId, {
      title: `${booking.trackingNumber} is now ${status}`,
      message: `${booking.serviceTitle} updated by ${user.name}.`,
      type: 'booking_status',
      trackingNumber: booking.trackingNumber,
    });

    return res.json({ booking });
  });

  router.patch('/:id/cancel', requireAuth, requireRole('customer', 'admin'), (req, res) => {
    const user = req.authUser;
    const booking = db.getBookings().find((b) => b.id === req.params.id);
    if (!booking) {
      return res.status(404).json({ message: 'Booking not found.' });
    }
    if (user.role === 'customer' && booking.customerId !== user.id) {
      return res.status(403).json({ message: 'You can only cancel your own bookings.' });
    }
    if (booking.status !== 'Requested') {
      return res.status(400).json({ message: 'Only bookings in Requested status can be cancelled.' });
    }

    const timestamp = new Date().toISOString();
    booking.status = 'Cancelled';
    booking.updatedAt = timestamp;
    booking.statusHistory.push({
      status: 'Cancelled',
      timestamp,
      actorName: user.name,
      actorRole: user.role,
      note: typeof req.body?.reason === 'string' ? req.body.reason.trim() : 'Cancelled by customer',
    });
    db.syncBooking(booking);

    io.to(`user:${booking.customerId}`).emit('booking:status_updated', booking);
    io.to('role:provider').emit('booking:status_updated', booking);
    io.to('role:admin').emit('booking:status_updated', booking);
    io.to(`track:${booking.trackingNumber}`).emit('booking:status_updated', booking);

    return res.json({ booking });
  });

  return router;
}
