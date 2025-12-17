import crypto from 'crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';

import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { smsProvider } from '../lib/sms';
import { logger } from '../lib/logger';
import { authenticate, requireAuth } from '../middleware/auth';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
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

const pickPrimaryFrontendUrl = (): string => {
  const candidates = env.FRONTEND_URL.split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return candidates[0] ?? env.FRONTEND_URL;
};

const buildSelfieCaptureUrl = (token: string): string => {
  const base = pickPrimaryFrontendUrl().replace(/\/+$/, '');
  const encoded = encodeURIComponent(token);
  return `${base}/verify/selfie?token=${encoded}`;
};

const phoneStartSchema = z.object({
  phoneNumber: z.string().min(6).max(32)
});

router.post('/phone/start', authenticate, requireAuth, async (req, res) => {
  try {
    const { phoneNumber } = phoneStartSchema.parse(req.body);
    const normalized = normalizePhoneNumber(phoneNumber);

    if (!normalized) {
      res.status(400).json({ ok: false, error: 'invalid_phone' });
      return;
    }

    await prisma.user.update({
      where: { id: req.user!.id },
      data: { phone: normalized, phoneVerifiedAt: null }
    });

    const result = await smsProvider.sendOtp(normalized);
    res.json({
      ok: true,
      mockCode:
        smsProvider.type === 'mock' && env.NODE_ENV !== 'production' ? result.mockCode ?? null : undefined
    });
  } catch (error) {
    logger.error('Identity phone start failed', { error });
    res.status(500).json({ ok: false, error: 'phone_verification_failed' });
  }
});

const phoneCheckSchema = z.object({
  phoneNumber: z.string().min(6).max(32),
  code: z.string().min(3).max(10)
});

router.post('/phone/check', authenticate, requireAuth, async (req, res) => {
  try {
    const { phoneNumber, code } = phoneCheckSchema.parse(req.body);
    const normalized = normalizePhoneNumber(phoneNumber);

    if (!normalized) {
      res.status(400).json({ ok: false, phoneVerified: false, error: 'invalid_phone' });
      return;
    }

    const valid = await smsProvider.verifyOtp(normalized, code);
    if (!valid) {
      res.status(400).json({ ok: false, phoneVerified: false, error: 'invalid_code' });
      return;
    }

    const now = new Date();
    await prisma.user.update({
      where: { id: req.user!.id },
      data: { phone: normalized, phoneVerifiedAt: now }
    });

    res.json({ ok: true, phoneVerified: true });
  } catch (error) {
    logger.error('Identity phone check failed', { error });
    res.status(500).json({ ok: false, phoneVerified: false, error: 'phone_verification_failed' });
  }
});

router.get('/status', authenticate, requireAuth, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        phoneVerifiedAt: true,
        selfieStatus: true,
        selfieReviewReason: true
      }
    });

    if (!user) {
      res.status(404).json({ ok: false, error: 'user_not_found' });
      return;
    }

    res.json({
      phoneVerified: Boolean(user.phoneVerifiedAt),
      phoneVerifiedAt: user.phoneVerifiedAt,
      selfieStatus: user.selfieStatus.toLowerCase(),
      selfieReviewReason: user.selfieReviewReason
    });
  } catch (error) {
    logger.error('Identity status lookup failed', { error });
    res.status(500).json({ ok: false, error: 'status_failed' });
  }
});

router.post('/selfie/session', authenticate, requireAuth, async (req, res) => {
  try {
    const userId = req.user!.id;
    const token = crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await prisma.selfieVerificationSession.create({
      data: { userId, token, expiresAt }
    });

    res.json({
      ok: true,
      token,
      captureUrl: buildSelfieCaptureUrl(token)
    });
  } catch (error) {
    logger.error('Identity selfie session creation failed', { error });
    res.status(500).json({ ok: false, error: 'selfie_session_failed' });
  }
});

router.get('/selfie/session/:token', async (req, res) => {
  try {
    const token = req.params.token;
    const session = await prisma.selfieVerificationSession.findUnique({ where: { token } });

    if (!session || session.status !== 'ACTIVE' || session.expiresAt.getTime() < Date.now()) {
      res.status(404).json({ ok: false, error: 'session_invalid' });
      return;
    }

    res.json({ ok: true });
  } catch (error) {
    logger.error('Identity selfie session lookup failed', { error });
    res.status(500).json({ ok: false, error: 'session_lookup_failed' });
  }
});

const allowedSelfieMimeTypes = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif'
]);

router.post('/selfie/upload', (req, res) => {
  (upload.single('file') as any)(req, res, async (uploadError: unknown) => {
    if (uploadError) {
      logger.warn('Selfie upload rejected by multer', { error: uploadError });
      res.status(400).json({ ok: false, error: 'file_upload_failed' });
      return;
    }

    try {
      const tokenSchema = z.object({ token: z.string().min(8) });
      const { token } = tokenSchema.parse(req.body);

      const session = await prisma.selfieVerificationSession.findUnique({ where: { token } });
      if (!session || session.status !== 'ACTIVE' || session.expiresAt.getTime() < Date.now()) {
        res.status(400).json({ ok: false, error: 'session_invalid' });
        return;
      }

      const file = (req as typeof req & { file?: Express.Multer.File }).file;
      if (!file) {
        res.status(400).json({ ok: false, error: 'file_required' });
        return;
      }

      if (!allowedSelfieMimeTypes.has(file.mimetype)) {
        res.status(400).json({ ok: false, error: 'unsupported_type' });
        return;
      }

      const now = new Date();
      const selfieBytes = Uint8Array.from(file.buffer);
      await prisma.$transaction([
        prisma.selfieVerificationSession.update({
          where: { token },
          data: {
            status: 'COMPLETED',
            completedAt: now,
            selfieMimeType: file.mimetype,
            selfieData: selfieBytes
          }
        }),
        prisma.user.update({
          where: { id: session.userId },
          data: {
            selfieStatus: 'PENDING',
            selfieReviewReason: null,
            selfieUploadedAt: now
          }
        })
      ]);

      res.json({ ok: true, status: 'pending' });
    } catch (error) {
      logger.error('Selfie upload failed', { error });
      res.status(500).json({ ok: false, error: 'selfie_upload_failed' });
    }
  });
});

export default router;
