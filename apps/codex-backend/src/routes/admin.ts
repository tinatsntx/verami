// file: src/routes/admin.ts
import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import createError from 'http-errors';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { authenticate, requireAuth } from '../middleware/auth';
import { emitToUser } from '../realtime/io';
import { computeNextStep, serializeUser } from './helpers';

const router = Router();

const requireAdmin = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user || req.user.role !== 'ADMIN') {
    return next(createError(403, 'Admin access required'));
  }
  return next();
};

router.post(
  '/admin/users/:id/approve',
  authenticate,
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      const userId = req.params.id;
      const user = await prisma.user.findUnique({
        where: { id: userId }
      });
      if (!user) {
        throw createError(404, 'User not found');
      }

      const result = await prisma.$transaction(async (tx) => {
        const updatedUser = await tx.user.update({
          where: { id: userId },
          data: { state: 'ACTIVE' }
        });

        await tx.profile.upsert({
          where: { userId },
          update: {
            visible: true,
            reviewNotes: null
          },
          create: {
            userId,
            visible: true
          }
        });

        const notification = await tx.notification.create({
          data: {
            userId,
            type: 'PROFILE_STATUS',
            payload: {
              status: 'ACTIVE'
            }
          }
        });

        return { updatedUser, notification };
      });

      emitToUser(userId, 'notifications:new', {
        type: 'PROFILE_STATUS',
        payload: result.notification.payload as Record<string, unknown>
      });

      res.json({
        user: serializeUser(result.updatedUser),
        nextStep: computeNextStep(result.updatedUser.state)
      });
    } catch (error) {
      next(error);
    }
  }
);

const requestChangesSchema = z.object({
  notes: z.string().min(1).max(2000)
});

router.post(
  '/admin/users/:id/request-changes',
  authenticate,
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      const { notes } = requestChangesSchema.parse(req.body);
      const userId = req.params.id;

      const result = await prisma.$transaction(async (tx) => {
        const updatedUser = await tx.user.update({
          where: { id: userId },
          data: { state: 'NEEDS_CHANGES' }
        });

        await tx.profile.upsert({
          where: { userId },
          update: {
            reviewNotes: notes,
            visible: false
          },
          create: {
            userId,
            reviewNotes: notes,
            visible: false
          }
        });

        const notification = await tx.notification.create({
          data: {
            userId,
            type: 'PROFILE_STATUS',
            payload: {
              status: 'NEEDS_CHANGES',
              notes
            }
          }
        });

        return { updatedUser, notification };
      });

      emitToUser(userId, 'notifications:new', {
        type: 'PROFILE_STATUS',
        payload: result.notification.payload as Record<string, unknown>
      });

      res.json({
        user: serializeUser(result.updatedUser),
        nextStep: computeNextStep(result.updatedUser.state)
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
