import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../db/store.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createServicesRouter(io) {
  const router = Router();

  router.get('/', (req, res) => {
    const { category, area, city, q } = req.query;
    let filtered = [...db.getServices()];

    if (typeof category === 'string' && category && category !== 'All') {
      filtered = filtered.filter((s) => s.category === category);
    }
    if (typeof city === 'string' && city && city !== 'All') {
      filtered = filtered.filter((s) => s.city.toLowerCase() === city.toLowerCase());
    }
    if (typeof area === 'string' && area && area !== 'All') {
      filtered = filtered.filter((s) => s.area.toLowerCase().includes(area.toLowerCase()));
    }
    if (typeof q === 'string' && q.trim()) {
      const needle = q.trim().toLowerCase();
      filtered = filtered.filter(
        (s) =>
          s.title.toLowerCase().includes(needle) ||
          s.description.toLowerCase().includes(needle) ||
          s.provider.name.toLowerCase().includes(needle) ||
          s.area.toLowerCase().includes(needle) ||
          s.city.toLowerCase().includes(needle),
      );
    }

    res.json({ services: filtered });
  });

  router.get('/:id', (req, res) => {
    const service = db.findServiceById(req.params.id);
    if (!service) {
      return res.status(404).json({ message: 'Service not found.' });
    }
    return res.json({ service });
  });

  router.post('/', requireAuth, requireRole('provider', 'admin'), (req, res) => {
    const user = req.authUser;
    const { title, titleUr, category, description, descriptionUr, pricePkr, durationMinutes, city, area } =
      req.body ?? {};
    if (
      typeof title !== 'string' ||
      title.trim().length < 4 ||
      !['Home Services', 'Health Appointments', 'Bills', 'Tutoring'].includes(category)
    ) {
      return res.status(400).json({ message: 'Valid service title and category are required.' });
    }
    const price = Number(pricePkr);
    const duration = Number(durationMinutes) || 60;
    if (!Number.isFinite(price) || price < 100 || price > 100000) {
      return res.status(400).json({ message: 'Price must be between PKR 100 and PKR 100,000.' });
    }

    const defaultImages = {
      'Home Services': '/src/assets/images/sahulat_home_electrical_1796549641465.jpg',
      'Health Appointments': '/src/assets/images/sahulat_health_doctor_1796549641818.jpg',
      Bills: '/src/assets/images/sahulat_bills_desk_1796549642483.jpg',
      Tutoring: '/src/assets/images/sahulat_tutor_mentorship_1796549641191.jpg',
    };

    const created = db.addService({
      id: `srv-${crypto.randomUUID().slice(0, 8)}`,
      title: title.trim(),
      titleUr: typeof titleUr === 'string' && titleUr.trim() ? titleUr.trim() : title.trim(),
      category,
      description:
        typeof description === 'string' && description.trim()
          ? description.trim()
          : 'Neighborhood specialist booking via Sahulat.',
      descriptionUr:
        typeof descriptionUr === 'string' && descriptionUr.trim()
          ? descriptionUr.trim()
          : 'سہولت کے ذریعے تصدیق شدہ سروس۔',
      pricePkr: price,
      durationMinutes: duration,
      city: typeof city === 'string' && city.trim() ? city.trim() : user.city,
      area: typeof area === 'string' && area.trim() ? area.trim() : user.area,
      imageUrl: defaultImages[category],
      provider: {
        id: user.id,
        name: user.name,
        city: user.city,
        area: user.area,
        rating: 4.8,
        completedJobs: 0,
        verified: Boolean(user.verified),
        verificationStatus: user.providerStatus || 'Pending',
        specialty: category,
        experienceYears: 3,
      },
    });

    io.emit('catalog:updated');
    return res.status(201).json({ service: created });
  });

  router.delete('/:id', requireAuth, requireRole('provider', 'admin'), (req, res) => {
    const service = db.findServiceById(req.params.id);
    if (!service) {
      return res.status(404).json({ message: 'Service not found.' });
    }
    if (req.authUser.role !== 'admin' && service.provider.id !== req.authUser.id) {
      return res.status(403).json({ message: 'You can only remove your own service listings.' });
    }
    db.removeService(service.id);
    io.emit('catalog:updated');
    return res.json({ ok: true });
  });

  return router;
}
