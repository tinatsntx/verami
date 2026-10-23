import { createHash, createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { issueConsentProof } from '../services/consentProof';
import { resetOtpGuards } from '../services/otpService';
import { verifyTurnstileToken } from '../services/turnstile';

vi.mock('../services/turnstile', () => ({
  verifyTurnstileToken: vi.fn().mockResolvedValue({ success: true }),
}));
vi.mock('../services/signupNotification', () => ({ notifyNewAccountSignup: vi.fn() }));

const SECRET = 'test-jwt-secret';
const ownerId = '10000000-0000-4000-8000-000000000001';
const otherId = '10000000-0000-4000-8000-000000000002';
const email = 'member@example.test';
const payload = { email, consentMatchmaking: true, consentVerification: true };
const privateProfile = {
  consentMatchmaking: false,
  consentVerification: false,
  bio: 'synthetic-private-bio',
  birthdate: new Date('1990-01-01'),
  photos: ['synthetic-private-photo'],
  lifestylePreferences: { private: 'synthetic-private-preferences' },
};
type Member = { id: string; email: string; profile: typeof privateProfile | null };
let members: Map<string, Member>;
let otp: { id: string; email: string; codeHash: string; attempts: number; expiresAt: Date } | null;
let update: ReturnType<typeof vi.spyOn>;
let upsert: ReturnType<typeof vi.spyOn>;

function addMember(
  id = ownerId,
  address = email,
  profile: Member['profile'] = { ...privateProfile },
) {
  const member = { id, email: address, profile };
  members.set(id, member);
  return member;
}

function accessToken(id = ownerId) {
  return jwt.sign({ sub: id }, SECRET);
}

function signedProof(overrides: Record<string, unknown> = {}) {
  const key = createHmac('sha256', SECRET).update('verami:auth-consent:v1').digest();
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    sub: ownerId,
    email,
    purpose: 'auth-consent',
    aud: 'verami:consent',
    iss: 'verami:otp',
    iat: now,
    exp: now + 600,
    ...overrides,
  };
  return jwt.sign(
    Object.fromEntries(Object.entries(claims).filter(([, value]) => value !== undefined)),
    key,
    { algorithm: 'HS256' },
  );
}

beforeEach(() => {
  vi.stubEnv('JWT_SECRET', SECRET);
  vi.stubEnv('JWT_ACCESS_SECRET', SECRET);
  vi.stubEnv('ENABLE_CSRF', 'false');
  vi.stubEnv('OTP_TEST_MODE', 'true');
  members = new Map();
  otp = null;
  resetOtpGuards();
  vi.mocked(verifyTurnstileToken).mockResolvedValue({
    enabled: false,
    success: true,
    reason: null,
    errorCodes: [],
  });
  vi.spyOn(prisma.user, 'findUnique').mockImplementation(
    (args: any) =>
      Promise.resolve(
        (args.where.id
          ? members.get(args.where.id)
          : [...members.values()].find((m) => m.email === args.where.email)) ?? null,
      ) as any,
  );
  upsert = vi.spyOn(prisma.user, 'upsert').mockImplementation((args: any) => {
    const existing = [...members.values()].find((m) => m.email === args.where.email);
    if (existing && args.update.profile) {
      existing.profile = { ...existing.profile, ...args.update.profile.upsert.update };
    }
    return Promise.resolve(existing ?? addMember(ownerId, args.create.email)) as any;
  });
  update = vi.spyOn(prisma.user, 'update').mockImplementation((args: any) => {
    const member = members.get(args.where.id)!;
    const changes = args.data.profile.upsert;
    member.profile = { ...(member.profile ?? changes.create), ...changes.update };
    // Deliberately return extra fields even with a select: serialization must
    // independently keep the API response restricted to consent flags.
    return Promise.resolve(member) as any;
  });
  vi.spyOn(prisma.accountDeletionRequest, 'findFirst').mockResolvedValue(null);
  vi.spyOn(prisma.userActivityDay, 'createMany').mockResolvedValue({ count: 1 });
  vi.spyOn(prisma.user, 'updateMany').mockResolvedValue({ count: 1 });
  vi.spyOn(prisma.otpToken, 'create').mockImplementation((args: any) => {
    otp = { id: 'synthetic-otp', ...args.data };
    return Promise.resolve(otp) as any;
  });
  vi.spyOn(prisma.otpToken, 'findMany').mockImplementation(
    () => Promise.resolve(otp ? [otp] : []) as any,
  );
  vi.spyOn(prisma.otpToken, 'update').mockImplementation(() => {
    otp!.attempts += 1;
    return Promise.resolve(otp) as any;
  });
  vi.spyOn(prisma.otpToken, 'deleteMany').mockImplementation(() => {
    otp = null;
    return Promise.resolve({ count: 1 }) as any;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('consent subject boundary', () => {
  it.each([undefined, 'Bearer syntactic-only', 'Bearer ', 'bearer fake', 'Basic fake'])(
    'denies unproven consent changes and profile leakage with %s authorization',
    async (authorization) => {
      const member = addMember();
      const app = createApp();
      const pending = request(app).post('/v1/auth/consent').send(payload);
      if (authorization !== undefined) pending.set('Authorization', authorization);
      const response = await pending.expect(401);
      expect(response.body.consent).toBeUndefined();
      expect(JSON.stringify(response.body)).not.toContain('synthetic-private');
      expect(member.profile).toEqual(privateProfile);
      expect(update).not.toHaveBeenCalled();
      expect(upsert).not.toHaveBeenCalled();
    },
  );

  it('does not create a new account from an unproven email', async () => {
    await request(createApp()).post('/v1/auth/consent').send(payload).expect(401);
    expect(members.size).toBe(0);
    expect(upsert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'preserves OTP enrollment and consent for existing account=%s',
    async (existing) => {
      if (existing) addMember();
      const app = createApp();
      const sent = await request(app).post('/v1/auth/request-otp').send({ email }).expect(200);
      expect(otp?.codeHash).toBe(createHash('sha256').update(sent.body.debugCode).digest('hex'));
      const verified = await request(app)
        .post('/v1/auth/verify-otp')
        .send({ email, code: sent.body.debugCode })
        .expect(200);
      expect(verified.body).toMatchObject({
        ok: true,
        userId: ownerId,
        consentToken: expect.any(String),
      });
      expect(verified.body.consent).toBeUndefined();
      expect(members.get(ownerId)?.profile?.consentMatchmaking).toBe(false);
      expect(otp).toBeNull();
      const response = await request(app)
        .post('/v1/auth/consent')
        .send({ ...payload, consentToken: verified.body.consentToken })
        .expect(200);
      expect(response.body).toEqual({
        ok: true,
        userId: ownerId,
        consent: { consentMatchmaking: true, consentVerification: true },
      });
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: ownerId },
          select: {
            id: true,
            profile: { select: { consentMatchmaking: true, consentVerification: true } },
          },
        }),
      );
      // Retry/withdrawal works during the proof lifetime without a login session.
      await request(app)
        .post('/v1/auth/consent')
        .send({ ...payload, consentToken: verified.body.consentToken, consentVerification: false })
        .expect(200);
      expect(members.get(ownerId)?.profile?.consentVerification).toBe(false);
      expect(members.size).toBe(1);
    },
  );

  it('does not issue proof for an invalid OTP or consume it into consent', async () => {
    otp = {
      id: 'synthetic-otp',
      email,
      codeHash: 'nonmatching',
      attempts: 0,
      expiresAt: new Date(Date.now() + 600000),
    };
    const response = await request(createApp())
      .post('/v1/auth/verify-otp')
      .send({ email, code: '000000' })
      .expect(400);
    expect(response.body.consentToken).toBeUndefined();
    expect(upsert).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'supports authenticated owner updates and withdrawal with profile=%s',
    async (hasProfile) => {
      const member = addMember(ownerId, email, hasProfile ? { ...privateProfile } : null);
      const app = createApp();
      const response = await request(app)
        .post('/v1/auth/consent')
        .set('Authorization', `Bearer ${accessToken()}`)
        .send({ ...payload, email: email.toUpperCase() })
        .expect(200);
      expect(response.body).toEqual({
        ok: true,
        userId: ownerId,
        consent: { consentMatchmaking: true, consentVerification: true },
      });
      await request(app)
        .post('/v1/auth/consent')
        .set('Authorization', `Bearer ${accessToken()}`)
        .send({ ...payload, consentMatchmaking: false, consentVerification: false })
        .expect(200);
      expect(member.profile).toMatchObject({
        consentMatchmaking: false,
        consentVerification: false,
      });
      if (hasProfile) expect(member.profile).toMatchObject(privateProfile);
      // Existing access tokens still reach protected routing after consent saves.
      await request(app)
        .post('/v1/account/does-not-exist')
        .set('Authorization', `Bearer ${accessToken()}`)
        .expect(404);
      expect(upsert).not.toHaveBeenCalled();
    },
  );

  it.each(['proof', 'bearer'])('rejects a foreign email with valid %s identity', async (mode) => {
    addMember();
    const victim = addMember(otherId, 'other@example.test');
    const pending = request(createApp()).post('/v1/auth/consent');
    if (mode === 'bearer') pending.set('Authorization', `Bearer ${accessToken()}`);
    await pending
      .send({
        ...payload,
        email: victim.email,
        ...(mode === 'proof' ? { consentToken: issueConsentProof({ id: ownerId, email }) } : {}),
      })
      .expect(403);
    expect(update).not.toHaveBeenCalled();
    expect(victim.profile).toEqual(privateProfile);
  });

  it.each([
    ['tampered', () => `${signedProof()}x`],
    ['wrong purpose', () => signedProof({ purpose: 'email-verify' })],
    ['wrong audience', () => signedProof({ aud: 'general-access' })],
    ['wrong issuer', () => signedProof({ iss: 'other' })],
    [
      'expired',
      () =>
        signedProof({
          iat: Math.floor(Date.now() / 1000) - 601,
          exp: Math.floor(Date.now() / 1000) - 1,
        }),
    ],
    ['no expiry', () => signedProof({ exp: undefined })],
    ['access token', () => accessToken()],
    ['unsigned', () => jwt.sign({ sub: ownerId, email }, '', { algorithm: 'none' })],
  ] as const)('rejects %s consent proof', async (_name, token) => {
    addMember();
    await request(createApp())
      .post('/v1/auth/consent')
      .send({ ...payload, consentToken: token() })
      .expect(401);
    expect(update).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('cannot use consent proof as a general sign-in bearer', async () => {
    addMember();
    const app = createApp();
    const token = issueConsentProof({ id: ownerId, email });
    await request(app)
      .post('/v1/auth/consent')
      .set('Authorization', `Bearer ${token}`)
      .send(payload)
      .expect(401);
    await request(app).get('/me').set('Authorization', `Bearer ${token}`).expect(401);
    expect(update).not.toHaveBeenCalled();
  });

  it('rejects conflicting authenticated and proof subjects', async () => {
    addMember();
    addMember(otherId, 'other@example.test');
    await request(createApp())
      .post('/v1/auth/consent')
      .set('Authorization', `Bearer ${accessToken(otherId)}`)
      .send({ ...payload, consentToken: issueConsentProof({ id: ownerId, email }) })
      .expect(403);
    expect(update).not.toHaveBeenCalled();
  });

  it('accepts matching authenticated and proof subjects', async () => {
    addMember();
    await request(createApp())
      .post('/v1/auth/consent')
      .set('Authorization', `Bearer ${accessToken()}`)
      .send({ ...payload, consentToken: issueConsentProof({ id: ownerId, email }) })
      .expect(200);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it.each(['deleted', 'email changed', 'replaced account'])(
    'rejects proof when subject was %s without recreating it',
    async (state) => {
      if (state === 'email changed') addMember(ownerId, 'changed@example.test');
      if (state === 'replaced account') addMember(otherId, email);
      await request(createApp())
        .post('/v1/auth/consent')
        .send({ ...payload, consentToken: issueConsentProof({ id: ownerId, email }) })
        .expect(state === 'email changed' ? 403 : 401);
      expect(update).not.toHaveBeenCalled();
      expect(upsert).not.toHaveBeenCalled();
    },
  );

  it('keeps browser CSRF protection and still requires subject proof after a valid CSRF token', async () => {
    const member = addMember();
    vi.stubEnv('ENABLE_CSRF', 'true');
    const app = createApp();
    const security = await request(app).get('/v1/csrf-token').expect(200);
    const cookie = security.headers['set-cookie'][0].split(';')[0];
    const csrf = security.body.csrfToken;
    const sent = await request(app)
      .post('/v1/auth/request-otp')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({ email })
      .expect(200);
    const verified = await request(app)
      .post('/v1/auth/verify-otp')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({ email, code: sent.body.debugCode })
      .expect(200);
    const proof = verified.body.consentToken;
    const pending = () =>
      request(app).post('/v1/auth/consent').set('Origin', 'https://intake.verami.app');
    await pending()
      .send({ ...payload, consentToken: proof })
      .expect(403);
    await pending()
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'wrong')
      .send({ ...payload, consentToken: proof })
      .expect(403);
    await pending().set('Cookie', cookie).set('X-CSRF-Token', csrf).send(payload).expect(401);
    await pending().set('Authorization', 'Bearer syntactic-only').send(payload).expect(401);
    await pending()
      .set('Authorization', 'Bearer syntactic-only')
      .send({ ...payload, consentToken: proof })
      .expect(401);
    expect(update).not.toHaveBeenCalled();
    expect(member.profile).toEqual(privateProfile);
    await pending()
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({ ...payload, consentToken: proof })
      .expect(200);
    await pending()
      .set('Authorization', `Bearer ${accessToken()}`)
      .send({ ...payload, consentVerification: false })
      .expect(200);
    expect(member.profile?.consentVerification).toBe(false);
  });
});
