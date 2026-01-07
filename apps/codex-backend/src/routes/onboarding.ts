// file: src/routes/onboarding.ts
import { Router } from 'express';
import { z } from 'zod';
import createError from 'http-errors';
import { prisma } from '../lib/prisma';
import { authenticate, requireAuth } from '../middleware/auth';
import { requireState } from '../middleware/requireState';
import { computeFeatureFlags, computeNextStep, serializeUser, toPrivateProfile } from './helpers';

const router = Router();

router.get('/me', authenticate, requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: {
        profile: true,
        intakes: {
          orderBy: { updatedAt: 'desc' },
          take: 1
        }
      }
    });

    if (!user) {
      throw createError(404, 'User not found');
    }

    const latestIntake = user.intakes[0] ?? null;
    const featureFlags = computeFeatureFlags(user.state);

    res.json({
      user: serializeUser(user),
      profile: toPrivateProfile(user.profile),
      intake: latestIntake && {
        id: latestIntake.id,
        status: latestIntake.status,
        updatedAt: latestIntake.updatedAt,
        payload: latestIntake.payload
      },
      features: featureFlags,
      nextStep: computeNextStep(user.state)
    });
  } catch (error) {
    next(error);
  }
});

const intakeSchema = z.object({
  payload: z.record(z.string(), z.any())
});

router.patch(
  '/onboarding/intake',
  authenticate,
  requireAuth,
  requireState('VERIFIED_ONBOARDING', 'NEEDS_CHANGES', 'PENDING_REVIEW', 'ACTIVE'),
  async (req, res, next) => {
    try {
      const { payload } = intakeSchema.parse(req.body);
      const userId = req.user!.id;

      const existingDraft = await prisma.intake.findFirst({
        where: { userId, status: 'DRAFT' },
        orderBy: { updatedAt: 'desc' }
      });

      const intake = existingDraft
        ? await prisma.intake.update({
            where: { id: existingDraft.id },
            data: {
              payload,
              updatedAt: new Date()
            }
          })
        : await prisma.intake.create({
            data: {
              userId,
              status: 'DRAFT',
              payload
            }
          });

      res.json({
        intake: {
          id: intake.id,
          status: intake.status,
          updatedAt: intake.updatedAt
        }
      });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  '/onboarding/submit',
  authenticate,
  requireAuth,
  requireState('VERIFIED_ONBOARDING', 'NEEDS_CHANGES', 'PENDING_REVIEW', 'ACTIVE'),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;

      const draft = await prisma.intake.findFirst({
        where: { userId, status: 'DRAFT' },
        orderBy: { updatedAt: 'desc' }
      });

      if (!draft) {
        throw createError(400, 'No draft intake to submit');
      }

      const submitted = await prisma.$transaction(async (tx) => {
        const intake = await tx.intake.update({
          where: { id: draft.id },
          data: {
            status: 'SUBMITTED'
          }
        });

        await tx.profile.upsert({
          where: { userId },
          update: {
            lastSubmittedAt: new Date(),
            reviewNotes: null,
            visible: false
          },
          create: {
            userId,
            lastSubmittedAt: new Date(),
            visible: false
          }
        });

        const user = await tx.user.update({
          where: { id: userId },
          data: {
            state: 'PENDING_REVIEW'
          }
        });

        return { intake, user };
      });

      res.json({
        intake: {
          id: submitted.intake.id,
          status: submitted.intake.status
        },
        user: serializeUser(submitted.user),
        nextStep: computeNextStep(submitted.user.state)
      });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
