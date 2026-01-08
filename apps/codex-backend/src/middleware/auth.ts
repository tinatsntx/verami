// file: src/middleware/auth.ts
import createError from 'http-errors';
import type { NextFunction, Request, Response } from 'express';
import { verifyAccessToken } from '../lib/jwt';
import { prisma } from '../lib/prisma';

const ACCESS_COOKIE = 'access_token';

const extractToken = (req: Request) => {
  if (req.cookies?.[ACCESS_COOKIE]) {
    return req.cookies[ACCESS_COOKIE] as string;
  }
  const header = req.get('authorization');
  if (header?.startsWith('Bearer ')) {
    return header.substring('Bearer '.length);
  }
  return undefined;
};

const isEmail = (value?: string | null): value is string => {
  if (!value) return false;
  return /^\S+@\S+\.\S+$/.test(value);
};

const normalizeEmail = (value?: string | null) => {
  if (!isEmail(value)) return null;
  return value.trim().toLowerCase();
};

const parseAdminEmails = (value: string | undefined): Set<string> => {
  if (!value) return new Set();
  return new Set(
    value
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0)
  );
};

const adminEmailSet = new Set<string>([
  ...parseAdminEmails(process.env.ADMIN_EMAILS),
  ...parseAdminEmails(process.env.ADMIN_EMAIL)
]);

const resolveUser = async (payload: { sub: string; email?: string | null }) => {
  const userById = await prisma.user.findUnique({
    where: { id: payload.sub }
  });
  if (userById) {
    return userById;
  }

  const email = normalizeEmail(payload.email ?? payload.sub);
  if (!email) {
    return null;
  }

  const existing = await prisma.user.findUnique({
    where: { email }
  });

  const now = new Date();

  if (existing) {
    if (existing.state === 'SUSPENDED') {
      return existing;
    }

    if (!existing.emailVerifiedAt || existing.state === 'UNVERIFIED') {
      const nextState = existing.state === 'UNVERIFIED' ? 'VERIFIED_ONBOARDING' : existing.state;
      await prisma.user.update({
        where: { id: existing.id },
        data: {
          emailVerifiedAt: existing.emailVerifiedAt ?? now,
          state: nextState
        }
      });
    }

    await prisma.profile.upsert({
      where: { userId: existing.id },
      update: {},
      create: { userId: existing.id }
    });

    return existing;
  }

  const created = await prisma.user.create({
    data: {
      email,
      emailVerifiedAt: now,
      state: 'VERIFIED_ONBOARDING'
    }
  });

  await prisma.profile.upsert({
    where: { userId: created.id },
    update: {},
    create: { userId: created.id }
  });

  return created;
};

export const authenticate = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const token = extractToken(req);
    if (!token) {
      return next();
    }
    const payload = verifyAccessToken(token);
    let user = await resolveUser({
      sub: payload.sub,
      email: (payload as { email?: string | null }).email ?? null
    });
    if (!user || user.state === 'SUSPENDED') {
      return next(createError(401, 'Unauthorized'));
    }
    const normalizedEmail =
      normalizeEmail(user.email) ??
      normalizeEmail((payload as { email?: string | null }).email ?? null) ??
      normalizeEmail(payload.sub);
    if (normalizedEmail && adminEmailSet.has(normalizedEmail) && user.role !== 'ADMIN') {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { role: 'ADMIN' }
      });
    }
    req.user = user;
    return next();
  } catch (error) {
    return next(createError(401, 'Unauthorized'));
  }
};

export const optionalAuthenticate = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const token = extractToken(req);
    if (!token) {
      return next();
    }
    const payload = verifyAccessToken(token);
    let user = await resolveUser({
      sub: payload.sub,
      email: (payload as { email?: string | null }).email ?? null
    });
    if (!user || user.state === 'SUSPENDED') {
      return next();
    }
    const normalizedEmail =
      normalizeEmail(user.email) ??
      normalizeEmail((payload as { email?: string | null }).email ?? null) ??
      normalizeEmail(payload.sub);
    if (normalizedEmail && adminEmailSet.has(normalizedEmail) && user.role !== 'ADMIN') {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { role: 'ADMIN' }
      });
    }
    req.user = user;
    return next();
  } catch {
    return next();
  }
};

export const requireAuth = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) {
    return next(createError(401, 'Unauthorized'));
  }
  return next();
};
