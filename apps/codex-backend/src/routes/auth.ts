// file: src/routes/auth.ts
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import createError from 'http-errors';
import { prisma } from '../lib/prisma';
import { createRateLimiter } from '../lib/rateLimit';
import { sendMagicLink } from '../lib/mailer';
import { smsProvider } from '../lib/sms';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { verifyTurnstileToken } from '../lib/turnstile';
import {
  hashToken,
  compareToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS
} from '../lib/jwt';
import { computeNextStep, serializeUser } from './helpers';
import { authenticate, requireAuth } from '../middleware/auth';
import type { Request, Response } from 'express';

const router = Router();

const emailLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => {
    const email = (req.body?.email as string | undefined)?.toLowerCase().trim();
    return `${req.ip}-${email ?? 'unknown'}`;
  },
  message: 'Too many verification emails requested. Try again later.'
});

const TURNSTILE_ERROR_MESSAGE = 'Complete the security check and try again.';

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

const enforceTurnstile = async (req: Request) => {
  const result = await verifyTurnstileToken(readTurnstileToken(req), req.ip ?? undefined);
  if (!result.success) {
    throw createError(400, TURNSTILE_ERROR_MESSAGE);
  }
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

type SessionContext = {
  refreshToken: string;
  accessToken: string;
  sessionId: string;
};

const baseCookieOptions = {
  httpOnly: true,
  sameSite: 'none' as const,
  secure: true,
  path: '/'
};

const setAuthCookies = (res: Response, ctx: SessionContext) => {
  res.cookie('access_token', ctx.accessToken, {
    ...baseCookieOptions,
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000
  });
  res.cookie('refresh_token', ctx.refreshToken, {
    ...baseCookieOptions,
    maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000
  });
  res.cookie('sid', ctx.sessionId, {
    ...baseCookieOptions,
    maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000
  });
};

const clearAuthCookies = (res: Response) => {
  res.clearCookie('access_token', baseCookieOptions);
  res.clearCookie('refresh_token', baseCookieOptions);
  res.clearCookie('sid', baseCookieOptions);
};

const startEmailSchema = z.object({
  email: z.string().email()
});

router.post('/start-email', emailLimiter, async (req, res, next) => {
  try {
    await enforceTurnstile(req);
    const { email } = startEmailSchema.parse(req.body);
    const normalizedEmail = email.toLowerCase().trim();

    let user = await prisma.user.findUnique({
      where: { email: normalizedEmail }
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          email: normalizedEmail,
          state: 'UNVERIFIED'
        }
      });
    } else if (!user.email) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { email: normalizedEmail }
      });
    }

    const token = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await prisma.verificationToken.create({
      data: {
        userId: user.id,
        type: 'EMAIL_MAGIC',
        target: normalizedEmail,
        token,
        expiresAt
      }
    });

    await sendMagicLink(normalizedEmail, token);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

const verifyEmailSchema = z.object({
  token: z.string().min(10)
});

const createSession = async (userId: string, req: Request) => {
  const sessionId = crypto.randomUUID();
  const refreshToken = signRefreshToken({ sub: userId, sid: sessionId });
  const refreshTokenHash = await hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);

  await prisma.session.create({
    data: {
      id: sessionId,
      userId,
      refreshTokenHash,
      userAgent: req.get('user-agent'),
      ip: req.ip,
      expiresAt
    }
  });

  return { sessionId, refreshToken };
};

const buildSessionContext = (userId: string, userState: string, userRole: string, sessionId: string, refreshToken: string) => {
  const accessToken = signAccessToken({ sub: userId, state: userState, role: userRole });
  return {
    sessionId,
    refreshToken,
    accessToken
  };
};

router.post('/verify-email', async (req, res, next) => {
  try {
    const { token } = verifyEmailSchema.parse(req.body);
    const verification = await prisma.verificationToken.findUnique({
      where: {
        type_token: {
          type: 'EMAIL_MAGIC',
          token
        }
      },
      include: { user: true }
    });

    if (
      !verification ||
      verification.consumedAt ||
      verification.expiresAt.getTime() < Date.now()
    ) {
      throw createError(400, 'Invalid or expired token');
    }

    const now = new Date();
    const nextState = verification.user.state === 'UNVERIFIED' ? 'VERIFIED_ONBOARDING' : verification.user.state;

    const updatedUser = await prisma.$transaction(async (tx) => {
      await tx.verificationToken.update({
        where: { id: verification.id },
        data: { consumedAt: now }
      });

      const user = await tx.user.update({
        where: { id: verification.userId },
        data: {
          email: verification.target,
          emailVerifiedAt: now,
          state: nextState
        }
      });

      await tx.profile.upsert({
        where: { userId: user.id },
        create: { userId: user.id },
        update: {}
      });

      return user;
    });

    const { sessionId, refreshToken } = await createSession(updatedUser.id, req);
    const sessionContext = buildSessionContext(
      updatedUser.id,
      updatedUser.state,
      updatedUser.role,
      sessionId,
      refreshToken
    );

    setAuthCookies(res, sessionContext);

    res.json({
      user: serializeUser(updatedUser),
      nextStep: computeNextStep(updatedUser.state)
    });
  } catch (error) {
    next(error);
  }
});

router.post('/refresh', authenticate, async (req, res, next) => {
  try {
    const refreshToken = (req.cookies?.refresh_token as string | undefined) ?? req.body?.refreshToken;
    if (!refreshToken) {
      throw createError(401, 'Missing refresh token');
    }
    const payload = verifyRefreshToken(refreshToken);
    const session = await prisma.session.findUnique({
      where: { id: payload.sid },
      include: { user: true }
    });
    if (!session || !session.user || session.revokedAt || session.expiresAt.getTime() < Date.now()) {
      throw createError(401, 'Session expired');
    }

    const valid = await compareToken(refreshToken, session.refreshTokenHash);
    if (!valid) {
      await prisma.session.update({
        where: { id: session.id },
        data: { revokedAt: new Date() }
      });
      throw createError(401, 'Session mismatch');
    }

    const newRefreshToken = signRefreshToken({ sub: session.userId, sid: session.id });
    const newHash = await hashToken(newRefreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);

    const updatedSession = await prisma.session.update({
      where: { id: session.id },
      data: {
        refreshTokenHash: newHash,
        expiresAt
      },
      include: { user: true }
    });

    const ctx = buildSessionContext(
      updatedSession.userId,
      updatedSession.user.state,
      updatedSession.user.role,
      updatedSession.id,
      newRefreshToken
    );

    setAuthCookies(res, ctx);

    res.json({
      user: serializeUser(updatedSession.user),
      nextStep: computeNextStep(updatedSession.user.state)
    });
  } catch (error) {
    next(error);
  }
});

router.post('/logout', authenticate, async (req, res, next) => {
  try {
    if (req.user && req.cookies?.sid) {
      await prisma.session.updateMany({
        where: {
          id: req.cookies.sid as string,
          userId: req.user.id,
          revokedAt: null
        },
        data: { revokedAt: new Date() }
      });
    }
    clearAuthCookies(res);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

const phoneSchema = z.object({
  phone: z.string().min(8).max(20)
});

router.post('/start-sms', authenticate, requireAuth, async (req, res, next) => {
  try {
    await enforceTurnstile(req);
    const { phone } = phoneSchema.parse(req.body);
    const normalized = phone.replace(/\s+/g, '');

    if (!req.user) {
      throw createError(401, 'Unauthorized');
    }

    if (smsProvider.type === 'twilio') {
      await smsProvider.sendOtp(normalized);
      res.status(200).json({ ok: true });
      return;
    }

    const code = crypto.randomInt(100000, 1_000_000).toString();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await prisma.verificationToken.create({
      data: {
        userId: req.user.id,
        type: 'SMS_OTP',
        target: normalized,
        token: code,
        expiresAt
      }
    });

    const response = await smsProvider.sendOtp(normalized, code);
    logger.info('Generated SMS verification code', {
      userId: req.user.id,
      phone: normalized.length > 4 ? `${normalized.slice(0, 2)}***${normalized.slice(-2)}` : 'redacted'
    });
    res.status(200).json({
      ok: true,
      mockCode: env.NODE_ENV !== 'production' ? response.mockCode ?? code : undefined
    });
  } catch (error) {
    next(error);
  }
});

const verifySmsSchema = z.object({
  phone: z.string().min(8).max(20),
  code: z.string().min(4).max(6)
});

router.post('/verify-sms', authenticate, requireAuth, async (req, res, next) => {
  try {
    if (!req.user) {
      throw createError(401, 'Unauthorized');
    }
    const { phone, code } = verifySmsSchema.parse(req.body);
    const normalized = phone.replace(/\s+/g, '');

    if (smsProvider.type === 'twilio') {
      const valid = await smsProvider.verifyOtp(normalized, code);
      if (!valid) {
        throw createError(400, 'Invalid or expired code');
      }

      const now = new Date();
      const user = await prisma.user.update({
        where: { id: req.user!.id },
        data: {
          phone: normalized,
          phoneVerifiedAt: now
        }
      });

      res.json({
        user: serializeUser(user),
        nextStep: computeNextStep(user.state)
      });
      return;
    }

    const record = await prisma.verificationToken.findFirst({
      where: {
        userId: req.user.id,
        type: 'SMS_OTP',
        token: code,
        target: normalized,
        consumedAt: null
      }
    });

    if (!record || record.expiresAt.getTime() < Date.now()) {
      throw createError(400, 'Invalid or expired code');
    }

    const now = new Date();
    const user = await prisma.$transaction(async (tx) => {
      await tx.verificationToken.update({
        where: { id: record.id },
        data: { consumedAt: now }
      });
      return tx.user.update({
        where: { id: req.user!.id },
        data: {
          phone: normalized,
          phoneVerifiedAt: now
        }
      });
    });

    res.json({
      user: serializeUser(user),
      nextStep: computeNextStep(user.state)
    });
  } catch (error) {
    if (isPhoneUniqueViolation(error)) {
      next(createError(400, 'Phone number already in use'));
      return;
    }
    next(error);
  }
});

const adminLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8)
});

router.post('/admin/login', async (req, res, next) => {
  try {
    const { email, password } = adminLoginSchema.parse(req.body);
    const normalizedEmail = email.toLowerCase().trim();
    const admin = await prisma.user.findUnique({
      where: { email: normalizedEmail }
    });
    if (!admin || admin.role !== 'ADMIN' || !admin.passwordHash) {
      throw createError(401, 'Invalid credentials');
    }

    const valid = await bcrypt.compare(password, admin.passwordHash);
    if (!valid) {
      throw createError(401, 'Invalid credentials');
    }

    const { sessionId, refreshToken } = await createSession(admin.id, req);
    const ctx = buildSessionContext(admin.id, admin.state, admin.role, sessionId, refreshToken);
    setAuthCookies(res, ctx);

    res.json({
      user: serializeUser(admin),
      nextStep: computeNextStep(admin.state)
    });
  } catch (error) {
    next(error);
  }
});

export default router;
