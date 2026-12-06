import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

const localEnvPath = path.join(backendRoot, '.env');
if (fs.existsSync(localEnvPath)) {
  dotenv.config({ path: localEnvPath });
} else {
  dotenv.config();
}

const runtimeJwtSecret = crypto.randomBytes(32).toString('hex');

export const env = {
  backendRoot,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGO_URI?.trim() || '',
  jwtSecret: process.env.JWT_SECRET?.trim() || runtimeJwtSecret,
  jwtExpiresInSeconds: Number(process.env.JWT_EXPIRES_IN_SECONDS) || 60 * 60 * 24 * 7,
  adminInviteCode: process.env.ADMIN_INVITE_CODE?.trim() || '',
  clientOrigin: process.env.CLIENT_ORIGIN?.trim() || '',
  appUrl: process.env.APP_URL?.trim() || '',
  dataFilePath: path.join(backendRoot, 'data', 'db.json'),
  uploadDir: path.join(backendRoot, 'uploads'),
  articleUploadDir: path.join(backendRoot, 'uploads', 'articles'),
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME?.trim() || '',
    apiKey: process.env.CLOUDINARY_API_KEY?.trim() || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET?.trim() || '',
  },
};

export function isAllowedOrigin(origin) {
  if (!origin) return true;
  const configured = [env.clientOrigin, env.appUrl].filter(Boolean);
  if (configured.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname.endsWith('.run.app')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
