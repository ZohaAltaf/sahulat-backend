import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { CloudinaryStorage } from 'multer-storage-cloudinary';
import { cloudinary, isCloudinaryConfigured } from '../config/cloudinary.js';
import { env } from '../config/env.js';

if (!fs.existsSync(env.articleUploadDir)) {
  fs.mkdirSync(env.articleUploadDir, { recursive: true });
}

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const storage = isCloudinaryConfigured()
  ? new CloudinaryStorage({
      cloudinary,
      params: {
        folder: 'sahulat-articles',
        allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
      },
    })
  : multer.diskStorage({
      destination: (_req, _file, cb) => {
        if (!fs.existsSync(env.articleUploadDir)) {
          fs.mkdirSync(env.articleUploadDir, { recursive: true });
        }
        cb(null, env.articleUploadDir);
      },
      filename: (_req, file, cb) => {
        const ext = MIME_TO_EXT[file.mimetype] || '.jpg';
        const safeName = `art-${Date.now()}-${crypto.randomUUID().slice(0, 12)}${ext}`;
        const resolved = path.resolve(env.articleUploadDir, safeName);
        if (!resolved.startsWith(env.articleUploadDir + path.sep)) {
          return cb(new Error('Invalid upload target path.'));
        }
        cb(null, safeName);
      },
    });

export const uploadArticleImage = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (Object.hasOwn(MIME_TO_EXT, file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only JPG, PNG, or WEBP article cover images are allowed.'));
    }
  },
});
