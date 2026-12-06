import http from 'node:http';
import cors from 'cors';
import express from 'express';
import { connectDatabase, isMongoActive } from './config/db.js';
import { env, isAllowedOrigin } from './config/env.js';
import { initializeStore } from './db/store.js';
import { createAdminRouter } from './routes/adminRoutes.js';
import { createArticlesRouter } from './routes/articleRoutes.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createBookingsRouter } from './routes/bookingsRoutes.js';
import { createNotificationsRouter } from './routes/notificationsRoutes.js';
import { createProviderRouter } from './routes/providerRoutes.js';
import { createServicesRouter } from './routes/servicesRoutes.js';
import { createSupportRouter } from './routes/supportRoutes.js';
import { createWalletRouter } from './routes/walletRoutes.js';
import { setupSocketServer } from './socket/index.js';

export async function initBackendStorage() {
  await connectDatabase();
  await initializeStore();
}

export function mountBackendRoutes(app, httpServer) {
  const io = setupSocketServer(httpServer);

  app.set('trust proxy', 1);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (isAllowedOrigin(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Origin not allowed by CORS'));
        }
      },
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'sahulat-backend',
      storageMode: isMongoActive() ? 'mongodb' : 'local-json',
      port: env.port,
    });
  });

  app.use('/api/auth', createAuthRouter(io));
  app.use('/api/services', createServicesRouter(io));
  app.use('/api/articles', createArticlesRouter());
  app.use('/api/bookings', createBookingsRouter(io));
  app.use('/api/wallet', createWalletRouter(io));
  app.use('/api/providers', createProviderRouter(io));
  app.use('/api/notifications', createNotificationsRouter());
  app.use('/api/admin', createAdminRouter(io));
  app.use('/api/support', createSupportRouter());

  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'API endpoint not found.' });
  });

  app.use((err, _req, res, _next) => {
    res.status(err.status || 400).json({ message: err.message || 'Request failed.' });
  });

  return { app, httpServer, io };
}

export function createStandaloneBackend() {
  const app = express();
  const httpServer = http.createServer(app);
  return mountBackendRoutes(app, httpServer);
}
