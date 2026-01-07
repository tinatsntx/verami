import { Router } from 'express';
import { z } from 'zod';
import createError from 'http-errors';
import { prisma } from '../lib/prisma';
import { authenticate, requireAuth } from '../middleware/auth';
import { requireState } from '../middleware/requireState';
import { toPrivateProfile } from './helpers';
import { validateProfileText } from '../policy/profileTextPolicy';
import { abuseGuardrailsEnabled } from '../services/abuseSignalService';

const router = Router();

const educationLevelSchema = z.enum([
  'HS',
  'SOME_COLLEGE',
  'BACHELORS',
  'MASTERS',
  'DOCTORATE',
  'TRADE',
  'OTHER',
  'PREFER_NOT'
]);
const financialComfortSchema = z.enum(['TIGHT', 'STABLE', 'COMFORTABLE', 'VERY_COMFORTABLE', 'PREFER_NOT']);
const spendingStyleSchema = z.enum(['SAVER', 'BALANCED', 'SPENDER', 'PREFER_NOT']);
const workIntensitySchema = z.enum([
  'PREDICTABLE',
  'SEASONAL',
  'STARTUP_HOURS',
  'TRAVEL_HEAVY',
  'SHIFT_WORK',
  'PREFER_NOT'
]);
const educationPreferenceSchema = z.enum(['NO_PREF', 'NICE_TO_HAVE', 'MUST_HAVE']);
const industrySchema = z.enum([
  'TECH',
  'HEALTHCARE',
  'EDUCATION',
  'GOVERNMENT',
  'TRADES',
  'CREATIVE',
  'FINANCE',
  'HOSPITALITY',
  'OTHER',
  'PREFER_NOT'
]);
const workStyleSchema = z.enum(['REMOTE', 'HYBRID', 'ONSITE', 'PREFER_NOT']);

const profileUpdateSchema = z
  .object({
    bio: z.string().trim().max(2000).optional().nullable(),
    educationLevel: educationLevelSchema.optional().nullable(),
    financialComfort: financialComfortSchema.optional().nullable(),
    spendingStyle: spendingStyleSchema.optional().nullable(),
    workIntensity: workIntensitySchema.optional().nullable(),
    educationPreferenceStrictness: educationPreferenceSchema.optional().nullable(),
    lifestylePreferences: z.record(z.any()).optional().nullable(),
    industry: industrySchema.optional().nullable(),
    workStyle: workStyleSchema.optional().nullable()
  })
  .strict();

router.patch(
  '/profiles/me',
  authenticate,
  requireAuth,
  requireState('VERIFIED_ONBOARDING', 'NEEDS_CHANGES', 'PENDING_REVIEW', 'ACTIVE'),
  async (req, res, next) => {
    try {
      const payload = profileUpdateSchema.parse(req.body);
      const userId = req.user!.id;

      const updateData: Record<string, unknown> = {};
      if (payload.bio !== undefined) {
        const normalizedBio = payload.bio ? payload.bio.trim() : null;
        if (normalizedBio && abuseGuardrailsEnabled()) {
          const policy = validateProfileText(normalizedBio);
          if (!policy.ok) {
            res.status(400).json({
              error: {
                code: policy.violation.code,
                message: policy.violation.message,
                details: policy.violation.details
              }
            });
            return;
          }
        }
        updateData.bio = normalizedBio;
      }

      if (payload.educationLevel !== undefined) updateData.educationLevel = payload.educationLevel;
      if (payload.financialComfort !== undefined) updateData.financialComfort = payload.financialComfort;
      if (payload.spendingStyle !== undefined) updateData.spendingStyle = payload.spendingStyle;
      if (payload.workIntensity !== undefined) updateData.workIntensity = payload.workIntensity;
      if (payload.educationPreferenceStrictness !== undefined) {
        updateData.educationPreferenceStrictness = payload.educationPreferenceStrictness;
      }
      if (payload.lifestylePreferences !== undefined) updateData.lifestylePreferences = payload.lifestylePreferences;
      if (payload.industry !== undefined) updateData.industry = payload.industry;
      if (payload.workStyle !== undefined) updateData.workStyle = payload.workStyle;

      if (Object.keys(updateData).length === 0) {
        throw createError(400, 'No profile updates provided');
      }

      const profile = await prisma.profile.upsert({
        where: { userId },
        update: updateData,
        create: {
          userId,
          ...(updateData as Record<string, never>)
        }
      });

      res.json({ profile: toPrivateProfile(profile) });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
