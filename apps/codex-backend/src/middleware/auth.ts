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

export const authenticate = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const token = extractToken(req);
    if (!token) {
      return next();
    }
    const payload = verifyAccessToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub }
    });
    if (!user || user.state === 'SUSPENDED') {
      return next(createError(401, 'Unauthorized'));
    }
    req.user = user;
    return next();
  } catch (error) {
    return next(createError(401, 'Unauthorized'));
  }
};

export const requireAuth = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user) {
    return next(createError(401, 'Unauthorized'));
  }
  return next();
};
