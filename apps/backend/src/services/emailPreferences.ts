import { createHmac } from 'node:crypto';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { MailService } from '@sendgrid/mail';
import type { EmailPreference, Prisma } from '../prismaClient';
import { prisma } from '../db/prisma';
import { readStableRuntimeSecret } from '../config/runtimeSecrets';
import { AppError } from '../middleware/errors';
import { mobileEnabled, recordMobileEvent } from './mobileEvents';

export const EMAIL_NOTICE_VERSION = '2026-09-09';
export type EmailCategory = 'launch' | 'product';
type Tx = Prisma.TransactionClient;
export const normalizePreferenceEmail = (email: string) => email.trim().toLowerCase();

function emailSecret(name: string) {
  const value = readStableRuntimeSecret(name);
  if (process.env.NODE_ENV === 'production' && value.length < 32) throw new Error(`${name} must contain at least 32 characters`);
  return value;
}

export function hashPreferenceEmail(email: string): string {
  const secret = emailSecret('EMAIL_PREFERENCES_IDENTITY_SECRET');
  return createHmac('sha256', secret).update(normalizePreferenceEmail(email)).digest('hex');
}

export async function lockEmailPreference(tx: Tx, emailHash: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${emailHash}, 0))`;
}

export function serializeEmailPreference(row: EmailPreference | null) {
  return {
    launch: row?.launch ?? false,
    product: row?.product ?? false,
    launchConsentAt: row?.launchConsentAt?.toISOString() ?? null,
    productConsentAt: row?.productConsentAt?.toISOString() ?? null,
    source: row?.source ?? 'default',
    noticeVersion: row?.noticeVersion ?? EMAIL_NOTICE_VERSION,
    updatedAt: row?.updatedAt?.toISOString() ?? null,
  };
}

// Only insert missing records. Historical consent can never overwrite an opt-out.
export async function ensureEmailPreference(email: string) {
  const normalized = normalizePreferenceEmail(email);
  const emailHash = hashPreferenceEmail(normalized);
  return prisma.$transaction(async (tx) => {
    await lockEmailPreference(tx, emailHash);
    const existing = await tx.emailPreference.findUnique({ where: { emailHash } });
    if (existing) return existing;
    const account = await tx.user.findFirst({ where: { email: { equals: normalized, mode: 'insensitive' } }, select: { id: true } });
    const pending = account ? await tx.accountDeletionRequest.findFirst({ where: { userId: account.id, status: { in: ['pending', 'in_progress', 'blocked'] } }, select: { id: true } }) : null;
    const waitlist = await tx.waitlistEntry.findFirst({
      where: {
        email: { equals: normalized, mode: 'insensitive' },
        emailConsentAt: { not: null },
        emailSuppressedAt: null,
      },
      select: { emailConsentAt: true },
    });
    return tx.emailPreference.create({
      data: {
        emailHash,
        launch: Boolean(waitlist?.emailConsentAt) && !pending,
        product: false,
        launchConsentAt: pending ? null : waitlist?.emailConsentAt ?? null,
        source: pending ? 'account_deletion' : waitlist ? 'waitlist_backfill' : 'default',
        noticeVersion: EMAIL_NOTICE_VERSION,
      },
    });
  });
}

export async function getAccountEmailPreferences(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, verified: true },
  });
  if (!user) throw new AppError(404, 'not_found');
  const pending = await prisma.accountDeletionRequest.findFirst({
    where: { userId, status: { in: ['pending', 'in_progress', 'blocked'] } },
    select: { id: true },
  });
  return {
    ...serializeEmailPreference(await ensureEmailPreference(user.email)),
    canSubscribe: user.verified && !pending,
  };
}

export async function updateAccountEmailPreferences(
  userId: string,
  patch: Partial<Record<EmailCategory, boolean>>,
) {
  return prisma.$transaction(async (tx) => {
    // Use the same lock order as deletion: account first, then email identity.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { email: true, verified: true },
    });
    if (!user) throw new AppError(404, 'not_found');
    const pending = await tx.accountDeletionRequest.findFirst({
      where: { userId, status: { in: ['pending', 'in_progress', 'blocked'] } },
      select: { id: true },
    });
    if ((patch.launch || patch.product) && (!user.verified || pending)) {
      throw new AppError(
        409,
        'subscription_unavailable',
        'Verify your email and cancel any pending account deletion before subscribing.',
      );
    }
    const emailHash = hashPreferenceEmail(user.email);
    await lockEmailPreference(tx, emailHash);
    const now = new Date();
    const historical = await tx.waitlistEntry.findFirst({
      where: { email: { equals: normalizePreferenceEmail(user.email), mode: 'insensitive' }, emailConsentAt: { not: null }, emailSuppressedAt: null },
      select: { emailConsentAt: true },
    });
    const data = {
      ...patch,
      source: 'account_settings',
      noticeVersion: EMAIL_NOTICE_VERSION,
      ...(patch.launch === true ? { launchConsentAt: now } : {}),
      ...(patch.product === true ? { productConsentAt: now } : {}),
    };
    const row = await tx.emailPreference.upsert({
      where: { emailHash },
      create: { emailHash, launch: Boolean(historical?.emailConsentAt) && !pending, launchConsentAt: historical?.emailConsentAt ?? null, ...data },
      update: data,
    });
    if (patch.launch !== undefined) {
      await tx.waitlistEntry.updateMany({
        where: { email: { equals: normalizePreferenceEmail(user.email), mode: 'insensitive' } },
        data: { emailSuppressedAt: patch.launch ? null : now },
      });
    }
    const audit = await tx.adminAudit.create({ data: { actor: `member:${userId}`, action: 'member.email_preferences.saved', entityType: 'user', entityId: userId, after: { fields: Object.keys(patch) } } });
    if (mobileEnabled()) await recordMobileEvent(tx, { userId, kind: 'sync', dedupeKey: `email-preferences:${audit.id}` });
    return { ...serializeEmailPreference(row), canSubscribe: user.verified && !pending };
  });
}

export async function suppressEmailForDeletion(tx: Tx, email: string, completed = false) {
  const emailHash = hashPreferenceEmail(email);
  await lockEmailPreference(tx, emailHash);
  const data = {
    launch: false,
    product: false,
    launchConsentAt: null,
    productConsentAt: null,
    source: 'account_deletion',
    noticeVersion: EMAIL_NOTICE_VERSION,
  };
  await tx.emailPreference.upsert({
    where: { emailHash },
    create: { emailHash, ...data },
    update: data,
  });
  const where = {
    email: { equals: normalizePreferenceEmail(email), mode: 'insensitive' as const },
  };
  if (completed) await tx.waitlistEntry.deleteMany({ where });
  else await tx.waitlistEntry.updateMany({ where, data: { emailSuppressedAt: new Date() } });
}

function tokenKeys() {
  return [
    emailSecret('EMAIL_UNSUBSCRIBE_SECRET'),
    ...(process.env.EMAIL_UNSUBSCRIBE_PREVIOUS_SECRETS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  ];
}

export function buildUnsubscribeUrl(row: Pick<EmailPreference, 'emailHash' | 'tokenVersion'>) {
  const token = jwt.sign(
    { sub: row.emailHash, version: row.tokenVersion, purpose: 'email-unsubscribe' },
    tokenKeys()[0],
    {
      algorithm: 'HS256',
      issuer: 'verami',
      audience: 'email-unsubscribe',
      noTimestamp: true,
    },
  );
  // Fragment stays out of HTTP request URLs, server logs, and Referer headers.
  const url = new URL(
    '/unsubscribe',
    process.env.EMAIL_PREFERENCES_FRONTEND_URL || 'https://intake.verami.app',
  );
  url.hash = `token=${token}`;
  return url.toString();
}

export async function unsubscribeEmail(token: string, category: EmailCategory | 'all') {
  let payload: JwtPayload | undefined;
  for (const key of tokenKeys()) {
    try {
      const candidate = jwt.verify(token, key, {
        algorithms: ['HS256'],
        issuer: 'verami',
        audience: 'email-unsubscribe',
      });
      if (typeof candidate !== 'string') payload = candidate;
      break;
    } catch {
      /* try retained signing keys */
    }
  }
  if (
    !payload ||
    payload.purpose !== 'email-unsubscribe' ||
    !/^[a-f0-9]{64}$/.test(payload.sub ?? '') ||
    !Number.isInteger(payload.version)
  ) {
    throw new AppError(
      400,
      'invalid_unsubscribe_link',
      'This link is invalid. Contact privacy@verami.app to unsubscribe.',
    );
  }
  const emailHash = payload.sub!;
  const version = payload.version;
  await prisma.$transaction(async (tx) => {
    await lockEmailPreference(tx, emailHash);
    const row = await tx.emailPreference.findUnique({ where: { emailHash } });
    if (!row || row.tokenVersion !== version)
      throw new AppError(
        400,
        'invalid_unsubscribe_link',
        'This link was replaced. Contact privacy@verami.app to unsubscribe.',
      );
    await tx.emailPreference.update({
      where: { emailHash },
      data: {
        ...(category === 'all' || category === 'launch' ? { launch: false } : {}),
        ...(category === 'all' || category === 'product' ? { product: false } : {}),
        source: 'unsubscribe',
        noticeVersion: EMAIL_NOTICE_VERSION,
      },
    });
    // The HMAC preference is authoritative even for historical exports or unlinked waitlist rows.
  });
  return { unsubscribed: true, category };
}

export async function revokeUnsubscribeTokens(emailHash: string) {
  return prisma.$transaction(async (tx) => {
    await lockEmailPreference(tx, emailHash);
    await tx.emailPreference.update({
      where: { emailHash },
      data: { tokenVersion: { increment: 1 } },
    });
  });
}

export async function exportWaitlistContacts(limit: number) {
  const items: Array<{
    email: string;
    intent: string | null;
    zip: string | null;
    source: string | null;
    joinedAt: string;
    consentedAt: string | null;
    unsubscribeUrl: string;
  }> = [];
  let cursor: string | undefined;
  while (items.length <= limit) {
    const rows = await prisma.waitlistEntry.findMany({
      where: { email: { not: null }, emailConsentAt: { not: null }, emailSuppressedAt: null },
      orderBy: { id: 'asc' },
      take: 100,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        email: true,
        intent: true,
        zip: true,
        source: true,
        createdAt: true,
        emailConsentAt: true,
      },
    });
    for (const row of rows) {
      const preference = await ensureEmailPreference(row.email!);
      if (!preference.launch) continue;
      items.push({
        email: row.email!,
        intent: row.intent,
        zip: row.zip,
        source: row.source,
        joinedAt: row.createdAt.toISOString(),
        consentedAt: row.emailConsentAt?.toISOString() ?? null,
        unsubscribeUrl: buildUnsubscribeUrl(preference),
      });
      if (items.length > limit) break;
    }
    if (rows.length < 100) break;
    cursor = rows[rows.length - 1].id;
  }
  return { items: items.slice(0, limit), truncated: items.length > limit };
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

export async function sendOptionalEmail(input: {
  email: string;
  category: EmailCategory;
  subject: string;
  text: string;
}): Promise<'sent' | 'suppressed' | 'disabled' | 'unavailable'> {
  if (process.env.OPTIONAL_EMAIL_ENABLED !== 'true') return 'disabled';
  if (!['launch', 'product'].includes(input.category)) return 'suppressed';
  try {
    const emailHash = hashPreferenceEmail(input.email);
    // Hold the consent lock through handoff: a completed opt-out cannot be overtaken by a queued send.
    return await prisma.$transaction(
      async (tx) => {
        await lockEmailPreference(tx, emailHash);
        const row = await tx.emailPreference.findUnique({ where: { emailHash } });
        if (!row?.[input.category]) return 'suppressed';
        if (!process.env.SENDGRID_API_KEY) return 'unavailable';
        const url = buildUnsubscribeUrl(row);
        const footer = `Verami · 539 W. Commerce St #3769, Dallas, TX 75208\nUnsubscribe: ${url}\nPrivacy: https://intake.verami.app/privacy`;
        const mailer = new MailService();
        mailer.setApiKey(process.env.SENDGRID_API_KEY);
        // Abort the provider request before the consent transaction's deadline.
        // A separate client avoids changing verification/recovery mail settings.
        mailer.setTimeout(10000);
        await mailer.send({
          to: normalizePreferenceEmail(input.email),
          from: process.env.MAIL_FROM || 'no-reply@verami.app',
          replyTo: 'privacy@verami.app',
          subject: input.subject,
          text: `${input.text}\n\n${footer}`,
          html: `<div style="font:16px/1.6 system-ui,sans-serif;max-width:640px;margin:auto"><p>${escapeHtml(input.text).replace(/\n/g, '<br>')}</p><hr><p>Verami<br>539 W. Commerce St #3769, Dallas, TX 75208<br><a href="${escapeHtml(url)}">Unsubscribe from optional emails</a> · <a href="https://intake.verami.app/privacy">Privacy policy</a></p></div>`,
          trackingSettings: {
            clickTracking: { enable: false, enableText: false },
            openTracking: { enable: false },
          },
        });
        return 'sent';
      },
      { timeout: 20000 },
    );
  } catch {
    // Do not log provider request bodies, email addresses, or capability links.
    return 'unavailable';
  }
}
