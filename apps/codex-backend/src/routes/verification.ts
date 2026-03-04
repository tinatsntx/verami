import { Router, type Request as ExpressRequest } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';

import { prisma } from '../lib/prisma';
import { smsProvider } from '../lib/sms';
import { logger } from '../lib/logger';
import { verifyTurnstileToken } from '../lib/turnstile';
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

type UserSchemaInfo = {
  table: string;
  idColumn: string;
  emailColumn: string;
  phoneColumn: string | null;
  phoneNumberColumn: string | null;
  phoneVerifiedAtColumn: string | null;
  phoneVerifiedColumn: string | null;
};

let cachedUserSchema: UserSchemaInfo | null = null;

const quoteIdent = (value: string) => `"${value.replace(/"/g, '""')}"`;
const rawIdent = (value: string) => Prisma.raw(quoteIdent(value));

const resolveUserSchema = async (): Promise<UserSchemaInfo> => {
  if (cachedUserSchema) {
    return cachedUserSchema;
  }

  const tableRows = await prisma.$queryRaw<{ table_name: string }[]>`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN ('User', 'users')
  `;

  const table =
    tableRows.find((row) => row.table_name === 'User')?.table_name ??
    tableRows.find((row) => row.table_name === 'users')?.table_name ??
    'users';

  const columnRows = await prisma.$queryRaw<{ column_name: string }[]>`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = ${table}
  `;
  const columnSet = new Set(columnRows.map((row) => row.column_name));

  const info: UserSchemaInfo = {
    table,
    idColumn: 'id',
    emailColumn: 'email',
    phoneColumn: columnSet.has('phone') ? 'phone' : null,
    phoneNumberColumn: columnSet.has('phone_number') ? 'phone_number' : null,
    phoneVerifiedAtColumn: columnSet.has('phoneVerifiedAt')
      ? 'phoneVerifiedAt'
      : columnSet.has('phone_verified_at')
        ? 'phone_verified_at'
        : null,
    phoneVerifiedColumn: columnSet.has('phoneVerified')
      ? 'phoneVerified'
      : columnSet.has('phone_verified')
        ? 'phone_verified'
        : null
  };

  cachedUserSchema = info;
  return info;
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

const readTurnstileToken = (req: ExpressRequest): string | null => {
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

const isUniqueConstraintError = (error: any) =>
  Boolean(
    error?.code === 'P2002' ||
      error?.code === '23505' ||
      (Array.isArray(error?.meta?.target) && error.meta.target.includes('phone'))
  );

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

const findUserIdByEmail = async (email: string): Promise<string | null> => {
  const schema = await resolveUserSchema();
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT ${rawIdent(schema.idColumn)} AS id
    FROM ${Prisma.raw(quoteIdent(schema.table))}
    WHERE ${rawIdent(schema.emailColumn)} = ${email}
    LIMIT 1
  `;
  return rows[0]?.id ?? null;
};

const ensureUserForEmail = async (email: string): Promise<string | null> => {
  const normalized = normalizeEmail(email);
  const existingId = await findUserIdByEmail(normalized);
  if (existingId) {
    return existingId;
  }

  const schema = await resolveUserSchema();
  try {
    const rows = await prisma.$queryRaw<{ id: string }[]>`
      INSERT INTO ${Prisma.raw(quoteIdent(schema.table))} (${rawIdent(schema.emailColumn)})
      VALUES (${normalized})
      RETURNING ${rawIdent(schema.idColumn)} AS id
    `;
    return rows[0]?.id ?? null;
  } catch (error) {
    logger.warn('Phone verification could not create user record', { error });
    return null;
  }
};

const updateUserPhone = async (userId: string, phone: string, verifiedAt: Date | null) => {
  const schema = await resolveUserSchema();
  const updates: { column: string; value: unknown }[] = [];

  if (schema.phoneColumn) {
    updates.push({ column: schema.phoneColumn, value: phone });
  }
  if (schema.phoneNumberColumn) {
    updates.push({ column: schema.phoneNumberColumn, value: phone });
  }
  if (schema.phoneVerifiedAtColumn) {
    updates.push({ column: schema.phoneVerifiedAtColumn, value: verifiedAt });
  }
  if (schema.phoneVerifiedColumn) {
    updates.push({ column: schema.phoneVerifiedColumn, value: Boolean(verifiedAt) });
  }

  if (!updates.length) {
    return;
  }

  const setClause = Prisma.join(
    updates.map((update) => Prisma.sql`${Prisma.raw(quoteIdent(update.column))} = ${update.value}`),
    ', '
  );

  await prisma.$executeRaw(
    Prisma.sql`UPDATE ${Prisma.raw(quoteIdent(schema.table))} SET ${setClause} WHERE ${rawIdent(schema.idColumn)} = ${userId}`
  );
};

router.post('/phone/start', async (req, res) => {
  let stage = 'parse';
  try {
    const turnstile = await verifyTurnstileToken(readTurnstileToken(req), req.ip ?? undefined);
    if (!turnstile.success) {
      res.status(400).json({ ok: false, error: 'turnstile_required' });
      return;
    }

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
    const userId = await ensureUserForEmail(payload.email);

    stage = 'update_user';
    if (userId) {
      try {
        await updateUserPhone(userId, normalizedPhone, null);
      } catch (updateError: any) {
        if (isUniqueConstraintError(updateError)) {
          res.status(400).json({ ok: false, error: 'phone_already_in_use' });
          return;
        }
        throw updateError;
      }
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
    const userId = await findUserIdByEmail(normalizeEmail(payload.email));

    if (!userId) {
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
          await updateUserPhone(userId, normalizedPhone, now);
        } catch (updateError: any) {
          if (isUniqueConstraintError(updateError)) {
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
        await updateUserPhone(userId, normalizedPhone, now);
      } catch (updateError: any) {
        if (isUniqueConstraintError(updateError)) {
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
