import { Router } from 'express';
import { z } from 'zod';

import { prisma } from '../lib/prisma';
import { smsProvider } from '../lib/sms';
import { logger } from '../lib/logger';

const router = Router();

const emailSchema = z.string().email();

const phoneStartSchema = z.object({
  email: emailSchema,
  phone: z.string().min(6).max(32).optional(),
  phoneNumber: z.string().min(6).max(32).optional(),
  country: z.string().optional()
});

const phoneCheckSchema = z.object({
  email: emailSchema,
  phone: z.string().min(6).max(32).optional(),
  phoneNumber: z.string().min(6).max(32).optional(),
  code: z.string().min(3).max(10),
  country: z.string().optional()
});

const normalizePhoneNumber = (value: string): string | null => {
  const trimmed = value.trim().replace(/\s+/g, '');
  if (!trimmed) {
    return null;
  }
  if (!/^\+?[0-9]{8,20}$/.test(trimmed)) {
    return null;
  }
  return trimmed.startsWith('+') ? trimmed : `+${trimmed}`;
};

const normalizeEmail = (value: string): string => value.trim().toLowerCase();

const ensureUserForEmail = async (email: string) => {
  const normalized = normalizeEmail(email);
  let user = await prisma.user.findUnique({ where: { email: normalized } });
  const now = new Date();

  if (!user) {
    user = await prisma.user.create({
      data: {
        email: normalized,
        emailVerifiedAt: now,
        state: 'VERIFIED_ONBOARDING'
      }
    });
  } else if (!user.emailVerifiedAt && user.state === 'UNVERIFIED') {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: now, state: 'VERIFIED_ONBOARDING' }
    });
  }

  await prisma.profile.upsert({
    where: { userId: user.id },
    update: {},
    create: { userId: user.id }
  });

  return user;
};

router.post('/phone/start', async (req, res) => {
  try {
    const payload = phoneStartSchema.parse(req.body);
    const rawPhone = payload.phone ?? payload.phoneNumber ?? '';
    const normalizedPhone = normalizePhoneNumber(rawPhone);

    if (!normalizedPhone) {
      res.status(400).json({ ok: false, error: 'invalid_phone' });
      return;
    }

    const user = await ensureUserForEmail(payload.email);

    await prisma.user.update({
      where: { id: user.id },
      data: { phone: normalizedPhone, phoneVerifiedAt: null }
    });

    const result = await smsProvider.sendOtp(normalizedPhone);
    res.json({
      ok: true,
      mockCode: smsProvider.type === 'mock' && process.env.NODE_ENV !== 'production' ? result.mockCode ?? null : undefined
    });
  } catch (error) {
    logger.error('Verification phone start failed', { error });
    res.status(500).json({ ok: false, error: 'phone_verification_failed' });
  }
});

router.post('/phone/check', async (req, res) => {
  try {
    const payload = phoneCheckSchema.parse(req.body);
    const rawPhone = payload.phone ?? payload.phoneNumber ?? '';
    const normalizedPhone = normalizePhoneNumber(rawPhone);

    if (!normalizedPhone) {
      res.status(400).json({ ok: false, error: 'invalid_phone' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizeEmail(payload.email) }
    });

    if (!user) {
      res.status(404).json({ ok: false, error: 'user_not_found' });
      return;
    }

    const valid = await smsProvider.verifyOtp(normalizedPhone, payload.code);
    if (!valid) {
      res.status(400).json({ ok: false, error: 'invalid_code' });
      return;
    }

    const now = new Date();
    try {
      await prisma.user.update({
        where: { id: user.id },
        data: { phone: normalizedPhone, phoneVerifiedAt: now }
      });
    } catch (updateError: any) {
      if (updateError?.code === 'P2002' || updateError?.meta?.target?.includes('phone')) {
        res.status(400).json({ ok: false, error: 'phone_already_in_use' });
        return;
      }
      throw updateError;
    }

    res.json({ ok: true, result: { status: 'approved' } });
  } catch (error) {
    logger.error('Verification phone check failed', { error });
    res.status(500).json({ ok: false, error: 'phone_verification_failed' });
  }
});

export default router;
