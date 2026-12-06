import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isCloudinaryConfigured } from '../config/cloudinary.js';
import { env } from '../config/env.js';
import { db } from '../db/store.js';
import { verifyJwt } from '../utils/crypto.js';

const VALID_CATEGORIES = [
  'Home Care Guides',
  'Health & Wellness',
  'Utility & Bills',
  'Education & Tutoring',
  'Community',
];

const VALID_STATUSES = ['pending', 'approved', 'rejected'];

function resolveOptionalAuthUser(req) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;
  const payload = verifyJwt(token);
  if (!payload) return null;
  const found = db.findUserById(payload.sub);
  if (!found || found.status === 'block') return null;
  return found;
}

export function getPublicArticles(req, res) {
  const { category, q } = req.query;
  let filtered = db.getArticles().filter((a) => a.status === 'approved');

  if (typeof category === 'string' && category && category !== 'All') {
    filtered = filtered.filter((a) => a.category === category);
  }
  if (typeof q === 'string' && q.trim()) {
    const needle = q.trim().toLowerCase();
    filtered = filtered.filter(
      (a) =>
        a.title.toLowerCase().includes(needle) ||
        a.summary.toLowerCase().includes(needle) ||
        a.authorName.toLowerCase().includes(needle) ||
        a.category.toLowerCase().includes(needle),
    );
  }

  return res.json({ articles: filtered });
}

export function getMyArticles(req, res) {
  const user = req.authUser;
  const mine = db.getArticles().filter((a) => a.authorId === user.id);
  return res.json({ articles: mine });
}

export function getAdminArticles(req, res) {
  const { status, q } = req.query;
  let list = [...db.getArticles()];

  if (typeof status === 'string' && status && status !== 'All') {
    list = list.filter((a) => a.status === status.toLowerCase());
  }
  if (typeof q === 'string' && q.trim()) {
    const needle = q.trim().toLowerCase();
    list = list.filter(
      (a) =>
        a.title.toLowerCase().includes(needle) ||
        a.summary.toLowerCase().includes(needle) ||
        a.authorName.toLowerCase().includes(needle) ||
        a.category.toLowerCase().includes(needle),
    );
  }

  return res.json({ articles: list });
}

export function getArticleById(req, res) {
  const articleId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const article = db.findArticleById(articleId);
  if (!article) {
    return res.status(404).json({ message: 'Article not found.' });
  }

  if (article.status !== 'approved') {
    const viewer = resolveOptionalAuthUser(req);
    if (!viewer || (viewer.role !== 'admin' && viewer.id !== article.authorId)) {
      return res.status(403).json({ message: 'This article is pending admin approval.' });
    }
  }

  return res.json({ article });
}

export function createArticle(req, res) {
  const user = req.authUser;
  const { title, category, summary, content } = req.body ?? {};
  const uploadedFile = req.file;

  if (!uploadedFile) {
    return res.status(400).json({ message: 'Cover image is required (JPG, PNG, or WEBP).' });
  }
  if (typeof title !== 'string' || title.trim().length < 4) {
    return res.status(400).json({ message: 'Article title must be at least 4 characters.' });
  }
  if (typeof summary !== 'string' || summary.trim().length < 10) {
    return res.status(400).json({ message: 'Article summary must be at least 10 characters.' });
  }
  if (typeof content !== 'string' || content.trim().length < 20) {
    return res.status(400).json({ message: 'Article content must be at least 20 characters.' });
  }

  const normalizedCategory = VALID_CATEGORIES.includes(category) ? category : 'Community';
  const usingCloudinary = isCloudinaryConfigured() && typeof uploadedFile.path === 'string' && uploadedFile.path.startsWith('http');
  const imageUrl = usingCloudinary
    ? uploadedFile.path
    : `/api/articles/uploads/${uploadedFile.filename}`;
  const imagePublicId = usingCloudinary ? String(uploadedFile.filename || '') : '';

  const timestamp = new Date().toISOString();
  const article = db.addArticle({
    id: `art-${crypto.randomUUID().slice(0, 8)}`,
    title: title.trim(),
    category: normalizedCategory,
    summary: summary.trim(),
    content: content.trim(),
    imageUrl,
    imagePublicId,
    authorId: user.id,
    authorName: user.name,
    authorEmail: user.email,
    authorRole: user.role,
    status: 'pending',
    reviewNote: '',
    reviewedBy: '',
    reviewedAt: '',
    createdAt: timestamp,
    updatedAt: timestamp,
  });

  // Notify admins via persisted polling notifications (no Socket.IO)
  for (const u of db.getUsers()) {
    if (u.role === 'admin') {
      db.prependNotification(u.id, {
        id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
        userId: u.id,
        title: 'New Article Awaiting Review',
        message: `${user.name} submitted "${article.title}" for approval.`,
        type: 'article_review',
        articleId: article.id,
        status: 'pending',
        read: false,
        createdAt: timestamp,
      });
    }
  }

  return res.status(201).json({
    article,
    message: 'Article submitted for admin approval.',
  });
}

export function updateArticleStatus(req, res) {
  const adminUser = req.authUser;
  const articleId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const article = db.findArticleById(articleId);
  if (!article) {
    return res.status(404).json({ message: 'Article not found.' });
  }

  const { status, action, reviewNote } = req.body ?? {};
  let nextStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';
  if (action === 'toggle') {
    nextStatus = article.status === 'approved' ? 'rejected' : 'approved';
  }

  if (!VALID_STATUSES.includes(nextStatus)) {
    return res.status(400).json({ message: 'Status must be pending, approved, or rejected.' });
  }

  const previousStatus = article.status;
  const timestamp = new Date().toISOString();
  article.status = nextStatus;
  article.reviewNote = typeof reviewNote === 'string' ? reviewNote.trim() : '';
  article.reviewedBy = adminUser.name;
  article.reviewedAt = timestamp;
  article.updatedAt = timestamp;
  db.syncArticle(article);

  if (nextStatus !== previousStatus && (nextStatus === 'approved' || nextStatus === 'rejected')) {
    const label = nextStatus === 'approved' ? 'Approved' : 'Rejected';
    db.prependNotification(article.authorId, {
      id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
      userId: article.authorId,
      title: `Article ${label}`,
      message:
        nextStatus === 'approved'
          ? `Your article "${article.title}" has been approved and is now published.`
          : `Your article "${article.title}" was rejected.${article.reviewNote ? ` Note: ${article.reviewNote}` : ''}`,
      type: 'article_status',
      articleId: article.id,
      status: nextStatus,
      read: false,
      createdAt: timestamp,
    });
  }

  return res.json({ article });
}

export function deleteArticle(req, res) {
  const user = req.authUser;
  const articleId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  const article = db.findArticleById(articleId);
  if (!article) {
    return res.status(404).json({ message: 'Article not found.' });
  }
  if (user.role !== 'admin' && article.authorId !== user.id) {
    return res.status(403).json({ message: 'You can only delete your own articles.' });
  }

  db.removeArticle(article.id);
  return res.json({ ok: true });
}

export function serveArticleUpload(req, res) {
  const rawName = String(req.params.filename || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(rawName) || rawName.includes('..')) {
    return res.status(400).json({ message: 'Invalid image filename.' });
  }

  const baseDir = path.resolve(env.articleUploadDir);
  const resolved = path.resolve(baseDir, rawName);
  if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return res.status(404).json({ message: 'Article image not found.' });
  }

  return res.sendFile(resolved);
}
