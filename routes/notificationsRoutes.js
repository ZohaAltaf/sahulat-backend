import { Router } from 'express';
import { db } from '../db/store.js';
import { requireAuth } from '../middleware/auth.js';

export function createNotificationsRouter() {
  const router = Router();

  router.get('/', requireAuth, (req, res) => {
    const list = db.getNotifications(req.authUser.id);
    const unreadCount = list.filter((n) => !n.read).length;
    res.json({ notifications: list, unreadCount });
  });

  router.patch('/:id/read', requireAuth, (req, res) => {
    const list = db.getNotifications(req.authUser.id);
    const item = list.find((n) => n.id === req.params.id);
    if (!item) {
      return res.status(404).json({ message: 'Notification not found.' });
    }
    item.read = true;
    db.syncNotifications(req.authUser.id);
    return res.json({ notification: item, unreadCount: list.filter((n) => !n.read).length });
  });

  router.post('/read-all', requireAuth, (req, res) => {
    const list = db.getNotifications(req.authUser.id);
    for (const item of list) {
      item.read = true;
    }
    db.syncNotifications(req.authUser.id);
    return res.json({ notifications: list, unreadCount: 0 });
  });

  return router;
}
