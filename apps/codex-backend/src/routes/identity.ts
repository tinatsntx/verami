import crypto from 'crypto';
import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';

import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { smsProvider } from '../lib/sms';
import { logger } from '../lib/logger';
import { verifyTurnstileToken } from '../lib/turnstile';
import { authenticate, requireAuth } from '../middleware/auth';
import { enqueueSelfieAutoReview } from '../services/selfieAutoReview';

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

const parseBooleanEnv = (value: string | undefined): boolean | null => {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(normalized)) {
    return false;
  }
  return null;
};

const isSelfieAutoReviewEnabled = (): boolean => {
  const explicit = parseBooleanEnv(process.env.AUTO_VERIFY_SELFIES);
  if (explicit !== null) {
    return explicit;
  }
  return env.NODE_ENV === 'production';
};

const SELFIE_AUTO_REVIEW_ENABLED = isSelfieAutoReviewEnabled();

const pickPrimaryFrontendUrl = (): string => {
  const candidates = env.FRONTEND_URL.split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return candidates[0] ?? env.FRONTEND_URL;
};

const getAllowedCaptureOrigins = (): Set<string> => {
  const configured = env.FRONTEND_URL.split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  const defaults = [
    'https://duet-concierge-web.onrender.com',
    'https://verami-intake-web-node.onrender.com',
    'https://verami.app',
    'https://www.verami.app',
    'https://intake.verami.app'
  ];

  if (env.NODE_ENV !== 'production') {
    defaults.push('http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173');
  }

  return new Set([...configured, ...defaults]);
};

const pickCaptureBase = (req: Request): string => {
  const origin = req.get('origin')?.trim();
  if (origin) {
    const allowed = getAllowedCaptureOrigins();
    if (allowed.has(origin)) {
      return origin;
    }
  }
  return pickPrimaryFrontendUrl();
};

const buildSelfieCaptureUrl = (req: Request, token: string): string => {
  const base = pickCaptureBase(req).replace(/\/+$/, '');
  const encoded = encodeURIComponent(token);
  return `${base}/verify/selfie?token=${encoded}`;
};

const phoneStartSchema = z.object({
  phoneNumber: z.string().min(6).max(32)
});

const readTurnstileToken = (req: Request): string | null => {
  const headerToken = req.get('x-turnstile-token');
  if (typeof headerToken === 'string' && headerToken.trim().length > 0) {
    return headerToken.trim();
  }
  const bodyToken = (req.body as { turnstileToken?: unknown } | undefined)?.turnstileToken;
  if (typeof bodyToken === 'string' && bodyToken.trim().length > 0) {
    return bodyToken.trim();
  }
  return null;
};

const isPhoneUniqueViolation = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const record = error as { code?: unknown; meta?: { target?: unknown } };
  if (record.code === 'P2002' || record.code === '23505') {
    return true;
  }
  return Array.isArray(record.meta?.target) && record.meta.target.includes('phone');
};

router.post('/phone/start', authenticate, requireAuth, async (req, res) => {
  try {
    const turnstile = await verifyTurnstileToken(readTurnstileToken(req), req.ip ?? undefined);
    if (!turnstile.success) {
      res.status(400).json({ ok: false, error: 'turnstile_required' });
      return;
    }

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
    if (isPhoneUniqueViolation(error)) {
      res.status(400).json({ ok: false, error: 'phone_already_in_use' });
      return;
    }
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
    if (isPhoneUniqueViolation(error)) {
      res.status(400).json({ ok: false, phoneVerified: false, error: 'phone_already_in_use' });
      return;
    }
    logger.error('Identity phone check failed', { error });
    res.status(500).json({ ok: false, phoneVerified: false, error: 'phone_verification_failed' });
  }
});

router.get('/status', authenticate, requireAuth, async (req, res) => {
  try {
    const userId = req.user!.id;
    let user: {
      phoneVerifiedAt: Date | null;
      selfieStatus?: string | null;
      selfieReviewReason?: string | null;
    } | null = null;

    try {
      user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
          phoneVerifiedAt: true,
          selfieStatus: true,
          selfieReviewReason: true
        }
      });
    } catch (error: unknown) {
      if ((error as { code?: string })?.code === 'P2022') {
        try {
          user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
              phoneVerifiedAt: true,
              selfieStatus: true
            }
          });
        } catch (fallbackError: unknown) {
          if ((fallbackError as { code?: string })?.code !== 'P2022') {
            throw fallbackError;
          }
        }
      } else {
        throw error;
      }
    }

    if (!user) {
      user = await prisma.user.findUnique({
        where: { id: userId },
        select: { phoneVerifiedAt: true }
      });
    }

    if (!user) {
      res.status(404).json({ ok: false, error: 'user_not_found' });
      return;
    }

    let selfieStatus = typeof user.selfieStatus === 'string' ? user.selfieStatus : 'NONE';
    if (!selfieStatus || selfieStatus.toUpperCase() === 'NONE') {
      try {
        const latestSession = await prisma.selfieVerificationSession.findFirst({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          select: { status: true, completedAt: true, expiresAt: true },
        });
        if (latestSession) {
          if (latestSession.status === 'COMPLETED') {
            selfieStatus = 'PENDING';
          } else if (latestSession.status === 'ACTIVE' && latestSession.expiresAt > new Date()) {
            selfieStatus = 'UPLOADING';
          }
        }
      } catch (sessionError: unknown) {
        const code = (sessionError as { code?: string })?.code;
        if (code !== 'P2021' && code !== 'P2022') {
          logger.warn('Identity selfie session lookup failed', { error: sessionError });
        }
      }
    }

    res.json({
      phoneVerified: Boolean(user.phoneVerifiedAt),
      phoneVerifiedAt: user.phoneVerifiedAt,
      selfieStatus: String(selfieStatus ?? 'NONE').toLowerCase(),
      selfieReviewReason: user.selfieReviewReason ?? null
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
      captureUrl: buildSelfieCaptureUrl(req, token)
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

      if (SELFIE_AUTO_REVIEW_ENABLED) {
        enqueueSelfieAutoReview({
          userId: session.userId,
          token
        });
      }

      res.json({ ok: true, status: 'pending' });
    } catch (error) {
      logger.error('Selfie upload failed', { error });
      res.status(500).json({ ok: false, error: 'selfie_upload_failed' });
    }
  });
});

export default router;
