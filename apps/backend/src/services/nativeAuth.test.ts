import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import express from 'express';
import request from 'supertest';
import { requestDataExport } from './accountDeletionService';
import { prisma } from '../db/prisma';
import { authMiddleware } from '../middleware/auth';
import { errorHandler } from '../middleware/errors';
import {
  exchangeNativeGrant,
  hashNativeToken,
  issueNativeGrant,
  NATIVE_REFRESH_REPLAY_WINDOW_MS,
  nativeChallenge,
  refreshNativeSession,
  revokeNativeSession,
} from './nativeAuth';

const describeDb =
  process.env.DATABASE_URL && process.env.SKIP_DB_TESTS !== '1' ? describe : describe.skip;
const users: string[] = [];
const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
async function member() {
  const user = await prisma.user.create({
    data: { email: `native-test-${crypto.randomUUID()}@example.com` },
  });
  users.push(user.id);
  return user;
}
async function signIn(userId: string) {
  const { code } = await issueNativeGrant(userId, nativeChallenge(verifier));
  return exchangeNativeGrant(code, verifier);
}
function protectedApp() {
  const app = express();
  app.get('/private', authMiddleware(), (req, res) => res.json({ id: req.user!.id }));
  app.use(errorHandler({ error: () => undefined }));
  return app;
}
describe('native PKCE', () => {
  it('matches the RFC 7636 S256 vector', () =>
    expect(nativeChallenge(verifier)).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'));
});
describeDb('native sessions (isolated database)', () => {
  beforeEach(() => {
    process.env.NATIVE_AUTH_ENABLED = 'true';
    process.env.JWT_SECRET = 'test-jwt-secret';
    process.env.JWT_ACCESS_SECRET = 'test-jwt-secret';
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  });
  it('requires the rollout flag', async () => {
    process.env.NATIVE_AUTH_ENABLED = 'false';
    await expect(issueNativeGrant('missing', nativeChallenge(verifier))).rejects.toMatchObject({
      statusCode: 503,
    });
  });
  it('rejects wrong PKCE without consuming a valid code, then permits exactly one exchange', async () => {
    const user = await member();
    const { code } = await issueNativeGrant(user.id, nativeChallenge(verifier));
    await expect(exchangeNativeGrant(code, 'x'.repeat(43))).rejects.toMatchObject({
      statusCode: 401,
    });
    const tokens = await exchangeNativeGrant(code, verifier);
    expect(tokens.expiresIn).toBe(900);
    expect(jwt.decode(tokens.accessToken)).toMatchObject({
      sub: user.id,
      tokenUse: 'native-access',
    });
    const result = await request(protectedApp())
      .get('/private')
      .set('Authorization', `Bearer ${tokens.accessToken}`);
    expect(result.status).toBe(200);
    await expect(exchangeNativeGrant(code, verifier)).rejects.toMatchObject({ statusCode: 401 });
  });
  it('rejects expired grants and malformed input', async () => {
    const user = await member();
    const { code } = await issueNativeGrant(user.id, nativeChallenge(verifier));
    await prisma.nativeAuthGrant.update({
      where: { codeHash: hashNativeToken(code) },
      data: { expiresAt: new Date(0) },
    });
    await expect(exchangeNativeGrant(code, verifier)).rejects.toMatchObject({ statusCode: 401 });
    await expect(exchangeNativeGrant({}, verifier)).rejects.toMatchObject({ statusCode: 401 });
    await expect(issueNativeGrant(user.id, 'plain-text')).rejects.toMatchObject({
      statusCode: 400,
    });
  });
  it('consumes a grant atomically under concurrent exchange', async () => {
    const user = await member();
    const { code } = await issueNativeGrant(user.id, nativeChallenge(verifier));
    const results = await Promise.allSettled([
      exchangeNativeGrant(code, verifier),
      exchangeNativeGrant(code, verifier),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });
  const ageConsumedToken = (refreshToken: string, ms: number) =>
    prisma.nativeRefreshToken.update({
      where: { tokenHash: hashNativeToken(refreshToken) },
      data: { consumedAt: new Date(Date.now() - ms) },
    });
  const signedInWith = async (accessToken: string) =>
    (await request(protectedApp()).get('/private').set('Authorization', `Bearer ${accessToken}`)).status;
  it('answers a lost-reply replay inside the window with the same successor and keeps the session', async () => {
    const first = await signIn((await member()).id);
    // The server rotates, but the reply never reaches the phone, which still holds the old token.
    const lost = await refreshNativeSession(first.refreshToken);
    const replay = await refreshNativeSession(first.refreshToken);
    expect(replay.refreshToken).toBe(lost.refreshToken);
    expect(await signedInWith(replay.accessToken)).toBe(200);
    // The successor then rotates normally and the session carries on.
    const later = await refreshNativeSession(replay.refreshToken);
    expect(later.refreshToken).not.toBe(replay.refreshToken);
    expect(await signedInWith(later.accessToken)).toBe(200);
  });
  it('revokes the family when the consumed token is replayed outside the window', async () => {
    const first = await signIn((await member()).id);
    const next = await refreshNativeSession(first.refreshToken);
    await ageConsumedToken(first.refreshToken, NATIVE_REFRESH_REPLAY_WINDOW_MS + 1_000);
    await expect(refreshNativeSession(first.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
    await expect(refreshNativeSession(next.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
    expect(await signedInWith(next.accessToken)).toBe(401);
  });
  it('revokes the family when an older token is replayed, even inside the window', async () => {
    const first = await signIn((await member()).id);
    const second = await refreshNativeSession(first.refreshToken);
    const third = await refreshNativeSession(second.refreshToken);
    await expect(refreshNativeSession(first.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
    await expect(refreshNativeSession(third.refreshToken)).rejects.toMatchObject({ statusCode: 401 });
    expect(await signedInWith(third.accessToken)).toBe(401);
  });
  it('rotates refresh tokens and revokes the family when a consumed token is replayed', async () => {
    const first = await signIn((await member()).id);
    const next = await refreshNativeSession(first.refreshToken);
    expect(next.refreshToken).not.toBe(first.refreshToken);
    await ageConsumedToken(first.refreshToken, NATIVE_REFRESH_REPLAY_WINDOW_MS + 1_000);
    await expect(refreshNativeSession(first.refreshToken)).rejects.toMatchObject({
      statusCode: 401,
    });
    await expect(refreshNativeSession(next.refreshToken)).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(
      (
        await request(protectedApp())
          .get('/private')
          .set('Authorization', `Bearer ${next.accessToken}`)
      ).status,
    ).toBe(401);
  });
  it('logout invalidates access immediately and is idempotent', async () => {
    const tokens = await signIn((await member()).id);
    await revokeNativeSession(tokens.refreshToken);
    await revokeNativeSession(tokens.refreshToken);
    expect(
      (
        await request(protectedApp())
          .get('/private')
          .set('Authorization', `Bearer ${tokens.accessToken}`)
      ).status,
    ).toBe(401);
    await expect(refreshNativeSession(tokens.refreshToken)).rejects.toMatchObject({
      statusCode: 401,
    });
  });
  it('deleting a member removes grants, sessions, and refresh credentials', async () => {
    const user = await member();
    const tokens = await signIn(user.id);
    const grant = await issueNativeGrant(user.id, nativeChallenge(verifier));
    await prisma.user.delete({ where: { id: user.id } });
    expect(
      await prisma.nativeAuthGrant.findUnique({ where: { codeHash: hashNativeToken(grant.code) } }),
    ).toBeNull();
    expect(
      await prisma.nativeRefreshToken.findUnique({
        where: { tokenHash: hashNativeToken(tokens.refreshToken) },
      }),
    ).toBeNull();
  });
  it('exports session metadata without bearer or refresh credentials', async () => {
    const user = await member(); const tokens = await signIn(user.id);
    const result = await requestDataExport(user.id);
    const job = await prisma.accountDataExportJob.findUnique({ where: { id: result.jobId } });
    const payload = job?.payload as any;
    expect(payload.nativeSessions).toHaveLength(1);
    expect(typeof payload.nativeSessions[0].createdAt).toBe('string');
    expect(JSON.stringify(payload)).not.toContain(tokens.accessToken);
    expect(JSON.stringify(payload)).not.toContain(tokens.refreshToken);
    expect(JSON.stringify(payload)).not.toContain('tokenHash');
  });

});
