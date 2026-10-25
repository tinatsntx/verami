import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { prisma } from '../db/prisma';
import { AppError } from '../middleware/errors';

const OPAQUE = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/;
export const hashNativeToken = (value: string) => createHash('sha256').update(value).digest('hex');
export const nativeChallenge = (value: string) =>
  createHash('sha256').update(value).digest('base64url');
const opaque = () => randomBytes(32).toString('base64url');
const rejected = () => new AppError(401, 'NATIVE_AUTH_INVALID', 'Please start sign-in again.');
// How long the just-consumed refresh token may be replayed after a reply was lost (cell handoff,
// app suspended, timeout). Inside the window the replay gets the same successor; anything else revokes.
export const NATIVE_REFRESH_REPLAY_WINDOW_MS = 60_000;
function signingSecret() {
  const secret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET;
  if (!secret)
    throw new AppError(503, 'NATIVE_AUTH_UNAVAILABLE', 'Sign-in is temporarily unavailable.');
  return secret;
}
// The successor is derived from the predecessor, so a lost-reply replay can be answered with the
// same refresh token without storing any token in plain text.
const successorOf = (refreshToken: string) =>
  createHmac('sha256', signingSecret()).update(`native-refresh-successor:${refreshToken}`).digest('base64url');
export function requireNativeAuth() {
  if (process.env.NATIVE_AUTH_ENABLED !== 'true') {
    throw new AppError(
      503,
      'NATIVE_AUTH_UNAVAILABLE',
      'iPhone sign-in is not available yet. Please try again later.',
    );
  }
}
function credentials(userId: string, sessionId: string, refreshToken: string) {
  const secret = signingSecret();
  return {
    accessToken: jwt.sign(
      { sub: userId, nativeSessionId: sessionId, tokenUse: 'native-access' },
      secret,
      {
        algorithm: 'HS256',
        expiresIn: 900,
        issuer: 'verami',
        audience: 'verami-ios',
      },
    ),
    refreshToken,
    expiresIn: 900,
  };
}
export async function issueNativeGrant(userId: string, challenge: unknown) {
  requireNativeAuth();
  if (typeof challenge !== 'string' || !OPAQUE.test(challenge)) {
    throw new AppError(400, 'INVALID_CHALLENGE', 'Please reopen sign-in from the iPhone app.');
  }
  const code = opaque();
  await prisma.nativeAuthGrant.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  await prisma.nativeSession.deleteMany({ where: { userId, expiresAt: { lte: new Date() } } });
  await prisma.nativeAuthGrant.create({
    data: {
      codeHash: hashNativeToken(code),
      userId,
      challenge,
      expiresAt: new Date(Date.now() + 120_000),
    },
  });
  return { code };
}
export async function exchangeNativeGrant(code: unknown, verifier: unknown) {
  requireNativeAuth();
  if (
    typeof code !== 'string' ||
    !OPAQUE.test(code) ||
    typeof verifier !== 'string' ||
    !VERIFIER.test(verifier)
  )
    throw rejected();
  const codeHash = hashNativeToken(code);
  const refreshToken = opaque();
  return prisma.$transaction(async (tx) => {
    const grant = await tx.nativeAuthGrant.findUnique({ where: { codeHash } });
    if (
      !grant ||
      grant.expiresAt <= new Date() ||
      !timingSafeEqual(Buffer.from(grant.challenge), Buffer.from(nativeChallenge(verifier)))
    )
      throw rejected();
    const consumed = await tx.nativeAuthGrant.deleteMany({
      where: { codeHash, expiresAt: { gt: new Date() } },
    });
    if (consumed.count !== 1) throw rejected();
    const session = await tx.nativeSession.create({
      data: {
        userId: grant.userId,
        expiresAt: new Date(Date.now() + 30 * 86400_000),
        refreshTokens: { create: { tokenHash: hashNativeToken(refreshToken) } },
      },
    });
    return credentials(grant.userId, session.id, refreshToken);
  });
}
export async function refreshNativeSession(refreshToken: unknown) {
  requireNativeAuth();
  if (typeof refreshToken !== 'string' || !OPAQUE.test(refreshToken)) throw rejected();
  const tokenHash = hashNativeToken(refreshToken);
  // A row lock serializes rotations and logout. Reuse revokes the entire family,
  // including access tokens, except the immediate predecessor replayed inside the
  // replay window while its successor is still unused. Commit revocation before returning the failure.
  const result = await prisma.$transaction(async (tx) => {
    const token = await tx.nativeRefreshToken.findUnique({ where: { tokenHash } });
    if (!token) return null;
    await tx.$queryRaw`SELECT id FROM native_sessions WHERE id = ${token.sessionId}::uuid FOR UPDATE`;
    const session = await tx.nativeSession.findUnique({ where: { id: token.sessionId } });
    const current = await tx.nativeRefreshToken.findUnique({ where: { tokenHash } });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
    const next = successorOf(refreshToken);
    if (current?.consumedAt) {
      const successor = await tx.nativeRefreshToken.findUnique({ where: { tokenHash: hashNativeToken(next) } });
      const lostReply =
        Date.now() - current.consumedAt.getTime() <= NATIVE_REFRESH_REPLAY_WINDOW_MS &&
        successor?.sessionId === session.id &&
        !successor.consumedAt;
      if (lostReply) return credentials(session.userId, session.id, next);
    }
    if (current?.consumedAt || !current) {
      await tx.nativeSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
      return null;
    }
    await tx.nativeRefreshToken.update({ where: { tokenHash }, data: { consumedAt: new Date() } });
    await tx.nativeRefreshToken.create({
      data: { sessionId: session.id, tokenHash: hashNativeToken(next) },
    });
    return credentials(session.userId, session.id, next);
  });
  if (!result) throw rejected();
  return result;
}
export async function revokeNativeSession(refreshToken: unknown) {
  if (typeof refreshToken === 'string' && OPAQUE.test(refreshToken)) {
    const token = await prisma.nativeRefreshToken.findUnique({
      where: { tokenHash: hashNativeToken(refreshToken) },
    });
    if (token)
      await prisma.nativeSession.updateMany({
        where: { id: token.sessionId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
  }
  return { ok: true };
}
