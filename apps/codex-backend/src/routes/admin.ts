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

router.post(
  '/admin/users/:id/delete',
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

      await prisma.user.delete({
        where: { id: userId }
      });

      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  }
);

const selfieNotesSchema = z.object({
  notes: z.string().min(1).max(2000).optional()
});

const selfieRejectSchema = z.object({
  reason: z.string().min(1).max(2000).optional()
});

const deleteByEmailSchema = z.object({
  email: z.string().email()
});

router.get(
  '/admin/selfies/pending',
  authenticate,
  requireAuth,
  requireAdmin,
  async (_req, res, next) => {
    try {
      const pending = await prisma.user.findMany({
        where: { selfieStatus: 'PENDING' },
        select: {
          id: true,
          email: true,
          selfieStatus: true,
          selfieReviewReason: true,
          selfieUploadedAt: true
        },
        orderBy: { selfieUploadedAt: 'desc' }
      });

      res.json({ ok: true, items: pending });
    } catch (error) {
      next(error);
    }
  }
);

router.get(
  '/admin/selfies/recent',
  authenticate,
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : NaN;
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 100) : 25;

      const reviewed = await prisma.user.findMany({
        where: { selfieStatus: { in: ['APPROVED', 'REJECTED'] } },
        select: {
          id: true,
          email: true,
          selfieStatus: true,
          selfieReviewReason: true,
          selfieUploadedAt: true
        },
        orderBy: { selfieUploadedAt: 'desc' },
        take: limit
      });

      res.json({ ok: true, items: reviewed });
    } catch (error) {
      next(error);
    }
  }
);

router.get(
  '/admin/selfies/:userId',
  authenticate,
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      const userId = req.params.userId;
      const session = await prisma.selfieVerificationSession.findFirst({
        where: {
          userId,
          status: 'COMPLETED',
          selfieData: { not: null }
        },
        orderBy: { completedAt: 'desc' }
      });

      if (!session || !session.selfieData) {
        res.status(404).json({ ok: false, error: 'selfie_not_found' });
        return;
      }

      res.setHeader('Content-Type', session.selfieMimeType ?? 'image/jpeg');
      res.send(session.selfieData);
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/admin/selfies/:userId/approve',
  authenticate,
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      const userId = req.params.userId;
      const { notes } = selfieNotesSchema.parse(req.body ?? {});

      const user = await prisma.user.update({
        where: { id: userId },
        data: {
          selfieStatus: 'APPROVED',
          selfieReviewReason: notes ?? 'manual_approved'
        }
      });

      res.json({
        user: serializeUser(user),
        nextStep: computeNextStep(user.state)
      });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/admin/selfies/:userId/reject',
  authenticate,
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      const userId = req.params.userId;
      const { reason } = selfieRejectSchema.parse(req.body ?? {});

      const user = await prisma.user.update({
        where: { id: userId },
        data: {
          selfieStatus: 'REJECTED',
          selfieReviewReason: reason ?? 'manual_rejected'
        }
      });

      res.json({
        user: serializeUser(user),
        nextStep: computeNextStep(user.state)
      });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/admin/users/delete-by-email',
  authenticate,
  requireAuth,
  requireAdmin,
  async (req, res, next) => {
    try {
      const { email } = deleteByEmailSchema.parse(req.body ?? {});
      const normalizedEmail = email.toLowerCase().trim();
      const user = await prisma.user.findUnique({
        where: { email: normalizedEmail }
      });

      if (!user) {
        throw createError(404, 'User not found');
      }

      await prisma.user.delete({
        where: { id: user.id }
      });

      res.json({ ok: true, deletedUserId: user.id });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
