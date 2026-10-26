import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { describeDb } from '../testUtils/describeDb';
import { assertJourneyTestDatabase } from '../testUtils/assertJourneyTestDatabase';
import { getOptionalEnv } from '../shared/env';
import { hashToken, sendCredentialVerificationEmail } from '../services/credentialClaims';
import { requestDataExport, fetchExportDownloadPayload } from '../services/accountDeletionService';
vi.mock('../services/credentialClaims', async original => ({ ...await original<typeof import('../services/credentialClaims')>(), sendCredentialVerificationEmail: vi.fn().mockResolvedValue(undefined) }));

describeDb('owned credentials, verification races and privacy', () => {
  const app = createApp(), ids = [randomUUID(), randomUUID()];
  const auth = (i = 0) => ({ Authorization: `Bearer ${jwt.sign({ sub: ids[i] }, getOptionalEnv('JWT_SECRET') || 'test-jwt-secret')}` });
  const claims: string[] = [];
  beforeAll(async () => {
    assertJourneyTestDatabase(); vi.stubEnv('CREDENTIALS_ENABLED', '1'); vi.stubEnv('NATIVE_MEMBER_SETTINGS_ENABLED', 'true'); vi.stubEnv('NATIVE_JOURNEY_ENABLED', 'true');
    for (const id of ids) await prisma.user.create({ data: { id, email: `${id}@example.invalid`, intakeComplete: true, verified: true } });
  });
  afterAll(async () => { await prisma.adminAudit.deleteMany({ where: { entityId: { in: claims } } }); await prisma.user.deleteMany({ where: { id: { in: ids } } }); vi.unstubAllEnvs(); });
  const create = async (payload: object) => { const response = await request(app).post('/v1/credentials').set(auth()).send(payload).expect(200); claims.push(response.body.claim.id); return response.body.claim.id as string; };
  it('requires ownership, hides disabled capabilities and validates domains', async () => {
    await request(app).get('/v1/credentials').expect(401);
    for (const domain of ['gmail.com', 'bad domain', 'a..edu', '-a.edu']) await request(app).post('/v1/credentials').set(auth()).send({ type: 'education', label: 'School', domain, method: 'domain_email' }).expect(400);
    const id = await create({ type: 'license', label: 'Professional license', licenseState: 'TX', licenseNumber: 'private-license', method: 'self_attested' });
    expect((await request(app).get('/v1/credentials').set(auth(1)).expect(200)).body.items).toEqual([]);
    await request(app).delete(`/v1/credentials/${id}`).set(auth(1)).expect(404);
    await request(app).post(`/v1/credentials/${id}/send-verify`).set(auth(1)).send({ email: 'member@example.edu' }).expect(404);
    vi.stubEnv('CREDENTIALS_ENABLED', '0'); await request(app).get('/v1/credentials').set(auth()).expect(404);
    expect((await request(app).get('/v1/mobile/config').set(auth())).body.credentialsEnabled).toBe(false);
    vi.stubEnv('CREDENTIALS_ENABLED', '1');
  });
  it('requires the exact domain and reserves only one concurrent email request', async () => {
    const id = await create({ type: 'education', label: 'Example school', domain: 'example.edu', method: 'domain_email' });
    await request(app).post(`/v1/credentials/${id}/send-verify`).set(auth()).send({ email: 'member@different.edu' }).expect(400);
    const send = () => request(app).post(`/v1/credentials/${id}/send-verify`).set(auth()).send({ email: 'member@example.edu' });
    const responses = await Promise.all([send(), send()]);
    expect(responses.filter(r => r.status === 200)).toHaveLength(1);
    expect([409, 429]).toContain(responses.find(r => r.status !== 200)!.status);
    expect(sendCredentialVerificationEmail).toHaveBeenCalledTimes(1);
    await send().expect(429);
    const args = vi.mocked(sendCredentialVerificationEmail).mock.calls[0][0];
    const token = new URL(args.verifyUrl).searchParams.get('token')!;
    const stored = await prisma.credentialClaim.findUniqueOrThrow({ where: { id } });
    expect(stored.verificationTokenHash).toBe(hashToken(token)); expect(stored.status).toBe('pending');
    await request(app).get('/v1/credentials/verify').query({ token }).expect(302);
    expect((await prisma.credentialClaim.findUniqueOrThrow({ where: { id } })).status).toBe('verified');
    const own = await request(app).get('/v1/credentials').set(auth()).expect(200);
    expect(JSON.stringify(own.body)).not.toContain(token); expect(JSON.stringify(own.body)).not.toContain(stored.verificationTokenHash);
    const audit = await prisma.adminAudit.findMany({ where: { entityId: id } });
    expect(audit.map(a => a.action)).toContain('member.credential.verified');
    expect(JSON.stringify(audit)).not.toMatch(/member@example.edu|private-license|Example school/);
  });
  it('expired, rejected, replaced and deleted links never verify a claim', async () => {
    for (const status of ['pending', 'rejected'] as const) {
      const id = await create({ type: 'employer', label: 'Example company', domain: 'example.org', method: 'domain_email' });
      const token = randomUUID(); await prisma.credentialClaim.update({ where: { id }, data: { status, verificationTokenHash: hashToken(token), verificationTokenExpiresAt: status === 'pending' ? new Date(0) : new Date(Date.now() + 60_000) } });
      const response = await request(app).get('/v1/credentials/verify').query({ token }).expect(302);
      expect(response.headers.location).toContain('verified=0');
      expect((await prisma.credentialClaim.findUniqueOrThrow({ where: { id } })).status).toBe(status);
      await request(app).delete(`/v1/credentials/${id}`).set(auth()).expect(200);
      expect((await request(app).get('/v1/credentials/verify').query({ token }).expect(302)).headers.location).toContain('invalid_token');
    }
  });
  it('recovers a provider email failure without leaving a usable pending token', async () => {
    const claim = await prisma.credentialClaim.create({ data: { userId: ids[1], type: 'employer', label: 'Another company', domain: 'example.org', method: 'domain_email' } }); claims.push(claim.id);
    vi.mocked(sendCredentialVerificationEmail).mockRejectedValueOnce(new Error('provider unavailable'));
    const send = () => request(app).post(`/v1/credentials/${claim.id}/send-verify`).set(auth(1)).send({ email: 'member@example.org' });
    await send().expect(503);
    expect(await prisma.credentialClaim.findUniqueOrThrow({ where: { id: claim.id } })).toMatchObject({ status: 'unverified', verificationTokenHash: null, verificationEmailSentAt: null });
    await send().expect(200);
    expect((await prisma.credentialClaim.findUniqueOrThrow({ where: { id: claim.id } })).status).toBe('pending');
  });
  it('exports owner details without verification tokens and account deletion cascades claims', async () => {
    const exportJob = await requestDataExport(ids[0]);
    const payload = JSON.parse((await fetchExportDownloadPayload(ids[0], exportJob.downloadToken!))!.payload);
    expect(payload.credentials.some((c: { licenseNumber: string }) => c.licenseNumber === 'private-license')).toBe(true);
    expect(JSON.stringify(payload.credentials)).not.toMatch(/verificationToken|tokenHash/);
    const otherClaim = await prisma.credentialClaim.create({ data: { userId: ids[1], type: 'education', label: 'Other school', method: 'domain_email', verificationTokenHash: hashToken('deleted-link-token'), verificationTokenExpiresAt: new Date(Date.now() + 60_000) } });
    await prisma.user.delete({ where: { id: ids[1] } });
    expect(await prisma.credentialClaim.findUnique({ where: { id: otherClaim.id } })).toBeNull();
    expect((await request(app).get('/v1/credentials/verify').query({ token: 'deleted-link-token' }).expect(302)).headers.location).toContain('invalid_token');
  });
});
