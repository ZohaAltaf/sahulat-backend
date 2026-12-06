import crypto from 'node:crypto';
import { Server as SocketIOServer } from 'socket.io';
import { isAllowedOrigin } from '../config/env.js';
import { db } from '../db/store.js';
import { verifyJwt } from '../utils/crypto.js';

export function setupSocketServer(httpServer) {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Origin not allowed by CORS'));
        }
      },
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : typeof socket.handshake.headers.authorization === 'string'
          ? socket.handshake.headers.authorization.replace(/^Bearer\s+/i, '')
          : '';
    if (!token) {
      return next(new Error('Authentication token required'));
    }
    const payload = verifyJwt(token);
    if (!payload) {
      return next(new Error('Invalid or expired token'));
    }
    socket.data.user = payload;
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(`user:${user.sub}`);
    socket.join(`role:${user.role}`);

    socket.on('track:subscribe', (trackingNumber) => {
      if (typeof trackingNumber === 'string' && /^SH-\d{4}-\d{4,}$/.test(trackingNumber)) {
        socket.join(`track:${trackingNumber}`);
      }
    });
  });

  return io;
}

export function addNotification(io, userId, payload) {
  const item = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    read: false,
    createdAt: new Date().toISOString(),
    ...payload,
  };
  db.prependNotification(userId, item);
  io.to(`user:${userId}`).emit('notification:new', item);
  return item;
}
