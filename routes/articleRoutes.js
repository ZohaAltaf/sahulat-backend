import { Router } from 'express';
import {
  createArticle,
  deleteArticle,
  getAdminArticles,
  getArticleById,
  getMyArticles,
  getPublicArticles,
  serveArticleUpload,
  updateArticleStatus,
} from '../controllers/articleController.js';
import { uploadArticleImage } from '../middleware/articleUpload.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createArticlesRouter() {
  const router = Router();

  router.get('/', getPublicArticles);
  router.get('/my', requireAuth, getMyArticles);
  router.get('/admin/all', requireAuth, requireRole('admin'), getAdminArticles);
  router.get('/uploads/:filename', serveArticleUpload);
  router.get('/:id', getArticleById);

  router.post('/', requireAuth, uploadArticleImage.single('image'), createArticle);
  router.patch('/:id/status', requireAuth, requireRole('admin'), updateArticleStatus);
  router.delete('/:id', requireAuth, deleteArticle);

  return router;
}
