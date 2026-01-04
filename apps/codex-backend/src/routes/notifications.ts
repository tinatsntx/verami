// file: src/routes/notifications.ts
import { Router } from 'express';
import createError from 'http-errors';
import { prisma } from '../lib/prisma';
import { authenticate, requireAuth } from '../middleware/auth';
import { requireLaunchGate } from '../middleware/requireLaunchGate';

const router = Router();

router.get('/notifications', authenticate, requireAuth, requireLaunchGate(), async (req, res, next) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: {
        userId: req.user!.id
      },
      orderBy: {
        createdAt: 'desc'
      },
      take: 50
    });

    res.json({ notifications });
  } catch (error) {
    next(error);
  }
});

router.post('/notifications/:id/read', authenticate, requireAuth, requireLaunchGate(), async (req, res, next) => {
  try {
    const notification = await prisma.notification.findUnique({
      where: { id: req.params.id }
    });
    if (!notification || notification.userId !== req.user!.id) {
      throw createError(404, 'Notification not found');
    }

    await prisma.notification.update({
      where: { id: notification.id },
      data: { readAt: new Date() }
    });

    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

export default router;
