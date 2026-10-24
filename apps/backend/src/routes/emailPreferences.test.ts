import jwt from 'jsonwebtoken';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { describeDb } from '../testUtils/describeDb';
import {
  buildUnsubscribeUrl,
  ensureEmailPreference,
  exportWaitlistContacts,
  getAccountEmailPreferences,
  hashPreferenceEmail,
  revokeUnsubscribeTokens,
  sendOptionalEmail,
  unsubscribeEmail,
  updateAccountEmailPreferences,
} from '../services/emailPreferences';
import {
  requestAccountDeletion,
  cancelAccountDeletionRequest,
  processDueAccountDeletionRequests,
  requestDataExport,
  fetchExportDownloadPayload,
} from '../services/accountDeletionService';

const mail = vi.hoisted(() => ({ send: vi.fn().mockResolvedValue(undefined), setApiKey: vi.fn(), setTimeout: vi.fn() }));
vi.mock('@sendgrid/mail', () => ({ default: mail, MailService: vi.fn(() => mail) }));
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.EMAIL_PREFERENCES_IDENTITY_SECRET = 'qa-identity-secret-only-not-for-production';
process.env.EMAIL_UNSUBSCRIBE_SECRET = 'qa-unsubscribe-secret-only-not-for-production';
const tokenFrom = (url: string) => new URLSearchParams(new URL(url).hash.slice(1)).get('token')!;

describeDb('email preferences against isolated Postgres', () => {
  const app = createApp();
  const userId = randomUUID();
  const email = `email-qa-${userId}@example.com`;
  const other = `email-qa-other-${userId}@example.com`;
  const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET!);
  const hashes = [hashPreferenceEmail(email), hashPreferenceEmail(other)];
  beforeAll(async () => {
    await prisma.user.create({ data: { id: userId, email, verified: true } });
  });
  beforeEach(async () => {
    await prisma.accountDataExportJob.deleteMany({ where: { userId } });
    await prisma.accountDeletionRequest.deleteMany({ where: { userId } });
    await prisma.waitlistEntry.deleteMany({ where: { email: { in: [email, other] } } });
    await prisma.emailPreference.deleteMany({ where: { emailHash: { in: hashes } } });
    await prisma.user.upsert({
      where: { id: userId },
      create: { id: userId, email, verified: true },
      update: { verified: true },
    });
    process.env.OPTIONAL_EMAIL_ENABLED = 'false';
    delete process.env.EMAIL_UNSUBSCRIBE_PREVIOUS_SECRETS;
    process.env.EMAIL_UNSUBSCRIBE_SECRET = 'qa-unsubscribe-secret-only-not-for-production';
    mail.send.mockClear();
  });
  afterAll(async () => {
    await prisma.accountDataExportJob.deleteMany({ where: { userId } });
    await prisma.accountDeletionRequest.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.waitlistEntry.deleteMany({ where: { email: { in: [email, other] } } });
    await prisma.emailPreference.deleteMany({ where: { emailHash: { in: hashes } } });
    delete process.env.OPTIONAL_EMAIL_ENABLED;
  });
  const waitlist = (address = email) =>
    prisma.waitlistEntry.create({
      data: { email: address, emailKey: `email:${address}`, emailConsentAt: new Date() },
    });
  it('backfills only local-launch consent, normalizes identity, and never replaces an opt-out', async () => {
    await waitlist();
    const first = await ensureEmailPreference(` ${email.toUpperCase()} `);
    expect(first).toMatchObject({ launch: true, product: false, emailHash: hashes[0] });
    expect(JSON.stringify(first)).not.toContain(email);
    await unsubscribeEmail(tokenFrom(buildUnsubscribeUrl(first)), 'all');
    expect(await ensureEmailPreference(email)).toMatchObject({ launch: false, product: false });
  });
  it('requires auth, rejects recipient injection, persists choices and allows pre-intake reads', async () => {
    await request(app).get('/v1/account/email-preferences').expect(401);
    await request(app)
      .patch('/v1/account/email-preferences')
      .set('Authorization', `Bearer ${token}`)
      .send({ product: true, email: other })
      .expect(400);
    await request(app)
      .patch('/v1/account/email-preferences')
      .set('Authorization', `Bearer ${token}`)
      .send({ launch: false, product: true })
      .expect(200);
    const response = await request(app)
      .get('/v1/account/email-preferences')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(response.body.data).toMatchObject({ launch: false, product: true });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(await prisma.emailPreference.findUnique({ where: { emailHash: hashes[1] } })).toBeNull();
  });
  it('rejects unverified opt-in while allowing opt-out', async () => {
    await prisma.user.update({ where: { id: userId }, data: { verified: false } });
    await expect(updateAccountEmailPreferences(userId, { product: true })).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(await updateAccountEmailPreferences(userId, { product: false })).toMatchObject({
      product: false,
    });
  });
  it('serializes concurrent partial updates without losing either choice', async () => {
    await Promise.all([
      updateAccountEmailPreferences(userId, { product: true }),
      updateAccountEmailPreferences(userId, { launch: true }),
    ]);
    expect(await getAccountEmailPreferences(userId)).toMatchObject({ launch: true, product: true });
  });
  it('public unsubscribe is idempotent, scoped, and does not mutate on GET', async () => {
    await updateAccountEmailPreferences(userId, { launch: true, product: true });
    const row = await ensureEmailPreference(email);
    const linkToken = tokenFrom(buildUnsubscribeUrl(row));
    expect(jwt.decode(linkToken)).not.toHaveProperty('exp');
    expect(JSON.stringify(jwt.decode(linkToken))).not.toContain(email);
    await request(app).get('/v1/email-preferences/unsubscribe').expect(405);
    for (let i = 0; i < 2; i++)
      await request(app)
        .post('/v1/email-preferences/unsubscribe')
        .send({ token: linkToken, category: 'product' })
        .expect(200);
    expect(await ensureEmailPreference(email)).toMatchObject({ launch: true, product: false });
    await request(app)
      .post('/v1/email-preferences/unsubscribe')
      .send({ token: `${linkToken}broken` })
      .expect(400);
    await revokeUnsubscribeTokens(row.emailHash);
    await request(app)
      .post('/v1/email-preferences/unsubscribe')
      .send({ token: linkToken })
      .expect(400);
  });
  it('keeps previous signing keys usable after rotation', async () => {
    const row = await ensureEmailPreference(email);
    const linkToken = tokenFrom(buildUnsubscribeUrl(row));
    process.env.EMAIL_UNSUBSCRIBE_PREVIOUS_SECRETS = process.env.EMAIL_UNSUBSCRIBE_SECRET;
    process.env.EMAIL_UNSUBSCRIBE_SECRET = 'qa-new-signing-secret-not-for-production';
    await expect(unsubscribeEmail(linkToken, 'all')).resolves.toMatchObject({ unsubscribed: true });
  });
  it('filters exports before counts and supplies usable recipient links', async () => {
    await waitlist();
    await waitlist(other);
    await updateAccountEmailPreferences(userId, { launch: false });
    const exported = await exportWaitlistContacts(1);
    expect(exported).toMatchObject({
      truncated: false,
      items: [{ email: other, unsubscribeUrl: expect.stringContaining('#token=') }],
    });
    await unsubscribeEmail(tokenFrom(exported.items[0].unsubscribeUrl), 'all');
    expect((await exportWaitlistContacts(1)).items).toEqual([]);
  });
  it('suppresses member and waitlist immediately, cancellation does not restore consent', async () => {
    await waitlist();
    await updateAccountEmailPreferences(userId, { launch: true, product: true });
    await requestAccountDeletion(userId);
    expect(await ensureEmailPreference(email)).toMatchObject({ launch: false, product: false });
    expect(
      (await prisma.waitlistEntry.findUnique({ where: { emailKey: `email:${email}` } }))
        ?.emailSuppressedAt,
    ).toBeInstanceOf(Date);
    await expect(updateAccountEmailPreferences(userId, { launch: true })).rejects.toMatchObject({
      statusCode: 409,
    });
    await cancelAccountDeletionRequest(userId);
    expect(await getAccountEmailPreferences(userId)).toMatchObject({
      launch: false,
      product: false,
      canSubscribe: true,
    });
  });
  it('hard deletion removes matching waitlist rows while suppression survives purge and re-registration', async () => {
    await waitlist();
    await updateAccountEmailPreferences(userId, { launch: true });
    await requestAccountDeletion(userId);
    await prisma.accountDeletionRequest.updateMany({
      where: { userId },
      data: { executableAt: new Date(0) },
    });
    await processDueAccountDeletionRequests();
    expect(await prisma.user.findUnique({ where: { id: userId } })).toBeNull();
    expect(await prisma.waitlistEntry.count({ where: { email } })).toBe(0);
    await waitlist();
    expect(await ensureEmailPreference(email)).toMatchObject({
      launch: false,
      product: false,
      launchConsentAt: null,
    });
    await prisma.user.create({ data: { id: userId, email, verified: true } });
    expect(await getAccountEmailPreferences(userId)).toMatchObject({
      launch: false,
      product: false,
    });
    expect(await updateAccountEmailPreferences(userId, { product: true })).toMatchObject({
      product: true,
    });
  });
  it('exports communication choices separately from matching preferences', async () => {
    await updateAccountEmailPreferences(userId, { product: true });
    const job = await requestDataExport(userId);
    const exported = await fetchExportDownloadPayload(userId, job.downloadToken!);
    expect(JSON.parse(exported!.payload)).toMatchObject({
      communicationPreferences: { product: true },
      preferences: null,
    });
    expect(JSON.stringify(exported?.payload)).not.toContain(hashes[0]);
  });
  it('gates sends, fails closed, and provides the address and valid opt-out footer', async () => {
    const input = {
      email,
      category: 'product' as const,
      subject: 'Verami product update',
      text: 'An optional update',
    };
    expect(await sendOptionalEmail(input)).toBe('disabled');
    process.env.OPTIONAL_EMAIL_ENABLED = 'true';
    process.env.SENDGRID_API_KEY = 'SG.synthetic-only';
    expect(await sendOptionalEmail(input)).toBe('suppressed');
    await updateAccountEmailPreferences(userId, { product: true });
    expect(await sendOptionalEmail(input)).toBe('sent');
    expect(mail.setTimeout).toHaveBeenCalledWith(10000);
    expect(mail.send).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining('539 W. Commerce St #3769'),
        html: expect.stringContaining('#token='),
      }),
    );
    await updateAccountEmailPreferences(userId, { product: false });
    expect(await sendOptionalEmail(input)).toBe('suppressed');
    const broken = vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(new Error('offline'));
    expect(await sendOptionalEmail(input)).toBe('unavailable');
    broken.mockRestore();
    expect(mail.send).toHaveBeenCalledTimes(1);
  });
});
