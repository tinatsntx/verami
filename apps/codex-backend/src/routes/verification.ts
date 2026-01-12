import { Router, type Request as ExpressRequest } from 'express';
import { z } from 'zod';

import { prisma } from '../lib/prisma';
import { smsProvider } from '../lib/sms';
import { logger } from '../lib/logger';
import { env } from '../config/env';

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

const normalizeBase = (value?: string | null): string => {
  if (!value) return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.replace(/\/+$/, '');
};

class ProxyError extends Error {
  status: number;
  payload: unknown;

  constructor(status: number, payload: unknown) {
    super(`Proxy HTTP ${status}`);
    this.status = status;
    this.payload = payload;
  }
}

const resolveProxyBase = (): string => {
  const explicit = normalizeBase(process.env.PHONE_VERIFICATION_PROXY_URL);
  if (explicit) {
    return explicit;
  }
  const appUrl = normalizeBase(env.APP_URL);
  if (appUrl.includes('onrender.com') || appUrl.includes('verami.app')) {
    return 'https://api.verami.app';
  }
  if (env.NODE_ENV === 'production') {
    return 'https://api.verami.app';
  }
  return '';
};

const proxyBase = resolveProxyBase();
const appBase = normalizeBase(env.APP_URL);
const proxyEnabled = Boolean(proxyBase && proxyBase !== appBase);

const buildProxyUrl = (path: string) => `${proxyBase}${path.startsWith('/') ? path : `/${path}`}`;

const postProxy = async <T>(path: string, payload: Record<string, unknown>): Promise<T> => {
  const response = await fetch(buildProxyUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const text = await response.text();
  const data = text ? (() => {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  })() : null;

  if (!response.ok) {
    throw new ProxyError(response.status, data);
  }

  return data as T;
};

const parseProxyErrorCode = (payload: unknown): string | null => {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  return typeof record.error === 'string' ? record.error : null;
};

const shouldDebug = (req: ExpressRequest): boolean => req.get('x-debug-phone') === '1';

const buildDebugPayload = (error: unknown, stage: string) => {
  if (!error || typeof error !== 'object') {
    return { stage, code: null, name: null };
  }
  const record = error as { code?: unknown; name?: unknown };
  const code =
    typeof record.code === 'string'
      ? record.code
      : typeof record.code === 'number'
        ? String(record.code)
        : null;
  const name = typeof record.name === 'string' ? record.name : null;
  return { stage, code, name };
};

const isPrismaUniqueError = (error: any) =>
  Boolean(error?.code === 'P2002' || (Array.isArray(error?.meta?.target) && error.meta.target.includes('phone')));

const readProviderCode = (error: any): string | null => {
  if (!error) return null;
  if (typeof error.code === 'string' && error.code.trim().length) {
    return error.code.trim();
  }
  if (typeof error.code === 'number' && Number.isFinite(error.code)) {
    return String(error.code);
  }
  if (typeof error.status === 'number' && Number.isFinite(error.status)) {
    return `status_${error.status}`;
  }
  return null;
};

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
  let stage = 'parse';
  try {
    const parsed = phoneStartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'invalid_payload' });
      return;
    }
    const payload = parsed.data;
    stage = 'normalize';
    const rawPhone = payload.phone ?? payload.phoneNumber ?? '';
    const normalizedPhone = normalizePhoneNumber(rawPhone);

    if (!normalizedPhone) {
      res.status(400).json({ ok: false, error: 'invalid_phone' });
      return;
    }

    stage = 'ensure_user';
    const user = await ensureUserForEmail(payload.email);

    stage = 'update_user';
    try {
      await prisma.user.update({
        where: { id: user.id },
        data: { phone: normalizedPhone, phoneVerifiedAt: null }
      });
    } catch (updateError: any) {
      if (isPrismaUniqueError(updateError)) {
        res.status(400).json({ ok: false, error: 'phone_already_in_use' });
        return;
      }
      throw updateError;
    }

    const proxyPayload = {
      email: payload.email,
      phone: normalizedPhone,
      country: payload.country
    };

    stage = 'proxy';
    if (proxyEnabled) {
      try {
        const proxyResult = await postProxy<Record<string, unknown>>('/v1/verification/phone/start', proxyPayload);
        res.json({ ok: true, result: proxyResult });
        return;
      } catch (error) {
        if (!(error instanceof ProxyError) || error.status >= 500) {
          logger.warn('Proxy verification start failed, falling back to local provider.', { error });
        } else {
          const proxyCode = parseProxyErrorCode(error.payload) ?? 'phone_verification_failed';
          res.status(error.status).json({ ok: false, error: proxyCode });
          return;
        }
      }
    }

    stage = 'sms';
    try {
      const result = await smsProvider.sendOtp(normalizedPhone);
      res.json({
        ok: true,
        mockCode: smsProvider.type === 'mock' && process.env.NODE_ENV !== 'production' ? result.mockCode ?? null : undefined
      });
    } catch (sendError: any) {
      const providerCode = readProviderCode(sendError);
      res.status(502).json({ ok: false, error: 'sms_provider_failed', providerCode });
    }
  } catch (error) {
    logger.error('Verification phone start failed', { stage, error });
    const debug = shouldDebug(req) ? buildDebugPayload(error, stage) : null;
    res.status(500).json({ ok: false, error: 'phone_verification_failed', ...(debug ? { debug } : {}) });
  }
});

router.post('/phone/check', async (req, res) => {
  let stage = 'parse';
  try {
    const parsed = phoneCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'invalid_payload' });
      return;
    }
    const payload = parsed.data;
    stage = 'normalize';
    const rawPhone = payload.phone ?? payload.phoneNumber ?? '';
    const normalizedPhone = normalizePhoneNumber(rawPhone);

    if (!normalizedPhone) {
      res.status(400).json({ ok: false, error: 'invalid_phone' });
      return;
    }

    stage = 'lookup_user';
    const user = await prisma.user.findUnique({
      where: { email: normalizeEmail(payload.email) }
    });

    if (!user) {
      res.status(404).json({ ok: false, error: 'user_not_found' });
      return;
    }

    const proxyPayload = {
      email: payload.email,
      phone: normalizedPhone,
      country: payload.country,
      code: payload.code
    };

    stage = 'proxy';
    if (proxyEnabled) {
      try {
        const proxyResult = await postProxy<Record<string, unknown>>('/v1/verification/phone/check', proxyPayload);
        const status =
          proxyResult && typeof proxyResult === 'object'
            ? ((proxyResult as Record<string, any>).result?.status as string | undefined)
            : undefined;
        if (status && status !== 'approved') {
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
          if (isPrismaUniqueError(updateError)) {
            res.status(400).json({ ok: false, error: 'phone_already_in_use' });
            return;
          }
          throw updateError;
        }

        res.json({ ok: true, result: { status: 'approved' } });
        return;
      } catch (error) {
        if (!(error instanceof ProxyError) || error.status >= 500) {
          logger.warn('Proxy verification check failed, falling back to local provider.', { error });
        } else {
          const proxyCode = parseProxyErrorCode(error.payload) ?? 'phone_verification_failed';
          res.status(error.status).json({ ok: false, error: proxyCode });
          return;
        }
      }
    }

    stage = 'sms';
    try {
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
        if (isPrismaUniqueError(updateError)) {
          res.status(400).json({ ok: false, error: 'phone_already_in_use' });
          return;
        }
        throw updateError;
      }

      res.json({ ok: true, result: { status: 'approved' } });
    } catch (verifyError: any) {
      const providerCode = readProviderCode(verifyError);
      res.status(502).json({ ok: false, error: 'sms_provider_failed', providerCode });
    }
  } catch (error) {
    logger.error('Verification phone check failed', { stage, error });
    const debug = shouldDebug(req) ? buildDebugPayload(error, stage) : null;
    res.status(500).json({ ok: false, error: 'phone_verification_failed', ...(debug ? { debug } : {}) });
  }
});

export default router;
