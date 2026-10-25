import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { send, create, find, update, updateMany, auditCreate, prismaMock } = vi.hoisted(() => {
  const mocks = {
    send: vi.fn(), create: vi.fn(), find: vi.fn(), update: vi.fn(), updateMany: vi.fn(), auditCreate: vi.fn(),
  };
  const prismaMock: Record<string, unknown> = {
    credentialClaim: { create: mocks.create, findUnique: mocks.find, update: mocks.update, updateMany: mocks.updateMany },
    adminAudit: { create: mocks.auditCreate },
  };
  prismaMock.$transaction = vi.fn(async (callback: (tx: unknown) => unknown) => callback(prismaMock));
  return { ...mocks, prismaMock };
});
vi.mock('@sendgrid/mail', () => ({ default: { setApiKey: vi.fn(), send } }));
vi.mock('../db/prisma', () => ({ prisma: prismaMock }));
vi.mock('./godMode', () => ({ isGodModeRequest: vi.fn().mockResolvedValue(false) }));

import { sendCredentialVerificationEmail } from './credentialClaims';
import { router } from '../routes/credentials';
import { errorHandler } from '../middleware/errors';

const owner = '11111111-1111-4111-8111-111111111111';
const id = '22222222-2222-4222-8222-222222222222';
const verificationUrl = 'https://verify.example.test/v1/credentials/verify?token=synthetic&next=credentials';
let claim: any;
function mail(overrides: Record<string, unknown> = {}) {
  return sendCredentialVerificationEmail({
    to: 'synthetic@example.test', label: 'Synthetic School', domain: 'example.test',
    verifyUrl: verificationUrl, ttlMinutes: 30, ...overrides,
  });
}
function appFor(userId = owner) {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { (req as any).user = { id: userId }; next(); });
  app.use('/credentials', router);
  app.use(errorHandler({ error: vi.fn() }));
  return app;
}
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv('SENDGRID_API_KEY', 'synthetic-mail-key');
  vi.stubEnv('CREDENTIALS_ENABLED', '1');
  vi.stubEnv('CREDENTIALS_VERIFY_BASE_URL', 'https://verify.example.test');
  send.mockResolvedValue(undefined);
  claim = {
    id, userId: owner, type: 'education', label: 'Synthetic School', domain: 'example.test',
    status: 'unverified', method: 'domain_email', verificationEmailSentAt: null,
    createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01'),
  };
  create.mockImplementation(async ({ data }) => { claim = { ...claim, ...data }; return claim; });
  find.mockImplementation(async () => claim);
  update.mockImplementation(async ({ data }) => { claim = { ...claim, ...data }; return claim; });
  updateMany.mockImplementation(async ({ where, data }) => {
    const matches = Object.entries(where).every(([key, value]) => {
      const current = claim[key];
      if (value instanceof Date || current instanceof Date) return String(current) === String(value);
      return current === value || (current == null && value == null);
    });
    if (!matches) return { count: 0 };
    claim = { ...claim, ...data };
    return { count: 1 };
  });
  auditCreate.mockImplementation(async () => ({ id: 'audit-1' }));
});
afterEach(() => { vi.unstubAllEnvs(); });

describe('credential verification email rendering boundary', () => {
  it.each([
    '</b><a href="https://example.invalid/">Injected</a><b>',
    '<img src=x onerror="alert(1)">',
    '<script>alert(1)</script>',
    '<STYLE>body{display:none}</STYLE>',
    '&lt;a href=&quot;https://example.invalid/&quot;&gt;literal entity&lt;/a&gt;',
  ])('renders member markup as literal label text: %s', async (label) => {
    await mail({ label });
    const html = send.mock.calls[0][0].html as string;
    expect(html.match(/<a\s/gi)).toHaveLength(1);
    expect(html).not.toMatch(/<(?:img|script|style)\b/i);
    expect(html).not.toContain(`<b>${label}</b>`);
    expect(html).toContain('Verify your credential');
    expect(html).toContain('https://verify.example.test/v1/credentials/verify?token=synthetic&amp;next=credentials');
  });

  it('preserves punctuation, Unicode, the verification action and expiration copy', async () => {
    await mail({ label: `O'Neill & École "Research"` });
    const message = send.mock.calls[0][0];
    expect(message.to).toBe('synthetic@example.test');
    expect(message.subject).toBe('Verify your credential on Verami');
    expect(message.html).toContain('O&#39;Neill &amp; École &quot;Research&quot;');
    expect(message.html).toContain('This link expires in 30 minutes.');
    expect(message.html.match(/<a\s/gi)).toHaveLength(1);
    expect(message.trackingSettings.clickTracking).toEqual({ enable: false, enableText: false });
  });

  it('escapes the other text and attribute representations at the same boundary', async () => {
    await mail({ domain: 'example.test</p><img src=x>', verifyUrl: `${verificationUrl}&label="quoted"` });
    const html = send.mock.calls[0][0].html as string;
    expect(html).not.toContain('<img');
    expect(html).toContain('example.test&lt;/p&gt;&lt;img src=x&gt;');
    expect(html).not.toContain('label="quoted"');
  });

  it.each(['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'JaVaScRiPt:alert(1)', 'java\tscript:alert(1)'])(
    'rejects active non-web verification URLs before mail handoff: %s', async (verifyUrl) => {
      await expect(mail({ verifyUrl })).rejects.toThrow('invalid_credential_verify_url');
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('preserves local HTTP links and fractional positive expiry values', async () => {
    await mail({ verifyUrl: 'http://localhost:3000/v1/credentials/verify?token=synthetic', ttlMinutes: 2.5 });
    expect(send.mock.calls[0][0].html).toContain('href="http://localhost:3000/v1/credentials/verify?token=synthetic"');
    expect(send.mock.calls[0][0].html).toContain('This link expires in 2.5 minutes.');
  });

  it('preserves explicit missing-provider failure without handing mail off', async () => {
    vi.stubEnv('SENDGRID_API_KEY', '');
    await expect(mail()).rejects.toThrow('sendgrid_not_configured');
    expect(send).not.toHaveBeenCalled();
  });
});

describe('member credential create and verification controls', () => {
  it('persists the original label but neutralizes its markup when sending verification', async () => {
    const app = appFor();
    const label = '</b><a href="https://example.invalid/">Injected</a><b>';
    await request(app).post('/credentials').send({ type: 'education', label, domain: 'example.test' }).expect(200);
    await request(app).post(`/credentials/${id}/send-verify`).send({ email: 'synthetic@example.test' }).expect(200);
    expect(claim.label).toBe(label);
    expect(claim.status).toBe('pending');
    expect(claim.verificationTokenHash).toMatch(/^[a-f0-9]{64}$/);
    const html = send.mock.calls[0][0].html as string;
    expect(html.match(/<a\s/gi)).toHaveLength(1);
    expect(html).not.toContain(label);
  });

  it('keeps owner, matching-domain and cooldown controls before mail handoff', async () => {
    await request(appFor('33333333-3333-4333-8333-333333333333'))
      .post(`/credentials/${id}/send-verify`).send({ email: 'synthetic@example.test' }).expect(404);
    await request(appFor()).post(`/credentials/${id}/send-verify`).send({ email: 'synthetic@other.test' }).expect(400);
    claim.verificationEmailSentAt = new Date();
    await request(appFor()).post(`/credentials/${id}/send-verify`).send({ email: 'synthetic@example.test' }).expect(429);
    expect(send).not.toHaveBeenCalled();
  });

  it('retains the existing retryable mail-failure rollback', async () => {
    send.mockRejectedValueOnce(new Error('synthetic provider failure'));
    await request(appFor()).post(`/credentials/${id}/send-verify`).send({ email: 'synthetic@example.test' }).expect(503);
    expect(claim).toMatchObject({ status: 'unverified', verificationTokenHash: null,
      verificationTokenExpiresAt: null, verificationEmailSentAt: null });
  });
});
