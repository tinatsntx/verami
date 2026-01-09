// file: src/lib/jwt.ts
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { env } from '../config/env';

export type AccessTokenPayload = {
  sub: string;
  state: string;
  role: string;
};

export type RefreshTokenPayload = {
  sub: string;
  sid: string;
};

export const ACCESS_TOKEN_TTL_SECONDS = env.ACCESS_TOKEN_TTL_MINUTES * 60;
export const REFRESH_TOKEN_TTL_SECONDS = env.SESSION_TTL_DAYS * 24 * 60 * 60;

const resolveAccessSecrets = (): string[] => {
  const secrets = [env.JWT_ACCESS_SECRET];
  const fallback = process.env.JWT_SECRET;
  if (fallback) {
    const trimmed = fallback.trim();
    if (trimmed.length && !secrets.includes(trimmed)) {
      secrets.push(trimmed);
    }
  }
  return secrets;
};

export const signAccessToken = (payload: AccessTokenPayload) =>
  jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: ACCESS_TOKEN_TTL_SECONDS
  });

export const verifyAccessToken = (token: string): AccessTokenPayload => {
  const secrets = resolveAccessSecrets();
  let lastError: unknown = null;
  for (const secret of secrets) {
    try {
      return jwt.verify(token, secret) as AccessTokenPayload;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('token_verification_failed');
};

export const signRefreshToken = (payload: RefreshTokenPayload) =>
  jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: REFRESH_TOKEN_TTL_SECONDS
  });

export const verifyRefreshToken = (token: string): RefreshTokenPayload =>
  jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;

export const hashToken = async (token: string) => bcrypt.hash(token, 10);
export const compareToken = async (token: string, hash: string) => bcrypt.compare(token, hash);
