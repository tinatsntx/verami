import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/paypalClient.js', () => ({
  verifyPaypalWebhookSignature: vi.fn(async () => true),
}));
vi.mock('../services/membershipService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/membershipService')>()),
  applyMembershipStatus: vi.fn(async () => undefined),
}));

import { prisma } from '../db/prisma';
import { applyMembershipStatus } from '../services/membershipService';
import { resolveMembershipSourceFromPlan } from '../services/membershipTier';
import { paypalWebhookHandler } from './paypalWebhook';

const userId = '00000000-0000-0000-0000-0000000000e1';
const subscriptionId = 'I-SYNTHETICWEBHOOK1';

function activationEvent(resource: Record<string, unknown>) {
  return {
    id: 'WH-SYNTHETIC-1',
    event_type: 'BILLING.SUBSCRIPTION.ACTIVATED',
    resource: {
      id: subscriptionId,
      status: 'ACTIVE',
      plan_id: 'P-SYNTHETIC',
      subscriber: {
        payer_id: 'SYNTHPAYER1',
        email_address: 'synthetic-payer-e1@example.test',
        name: { given_name: 'Synthetic', surname: 'Payer' },
      },
      ...resource,
    },
  };
}

async function deliver(event: Record<string, unknown>) {
  const rawBody = JSON.stringify(event);
  const req = { body: Buffer.from(rawBody, 'utf8'), headers: {} } as unknown as Request;
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  await paypalWebhookHandler(req, res as unknown as Response);
  return { res, rawBody };
}

function stubPrisma(user: Record<string, unknown> | null) {
  vi.spyOn(prisma.paypalWebhookEvent, 'findUnique').mockResolvedValue(null as never);
  const eventUpsert = vi.spyOn(prisma.paypalWebhookEvent, 'upsert').mockResolvedValue({} as never);
  vi.spyOn(prisma.paypalSubscription, 'findUnique').mockResolvedValue(null as never);
  const subscriptionUpsert = vi
    .spyOn(prisma.paypalSubscription, 'upsert')
    .mockResolvedValue({} as never);
  const userLookup = vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(user as never);
  return { eventUpsert, subscriptionUpsert, userLookup };
}

beforeEach(() => {
  process.env.PAYPAL_WEBHOOK_ID = 'synthetic-webhook-id';
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('paypal webhook', () => {
  it('records the subscription and membership for an existing user as before', async () => {
    const { eventUpsert, subscriptionUpsert } = stubPrisma({ id: userId, paypalPayerId: null });
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const event = activationEvent({ custom_id: userId });

    const { res, rawBody } = await deliver(event);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({ ok: true, handled: true, duplicate: false });
    expect(subscriptionUpsert).toHaveBeenCalledTimes(1);
    expect(subscriptionUpsert).toHaveBeenCalledWith({
      where: { subscriptionId },
      create: {
        userId,
        subscriptionId,
        payerId: 'SYNTHPAYER1',
        status: 'ACTIVE',
        planId: 'P-SYNTHETIC',
        nextBillingTime: null,
        raw: event.resource,
      },
      update: {
        status: 'ACTIVE',
        payerId: 'SYNTHPAYER1',
        planId: 'P-SYNTHETIC',
        nextBillingTime: null,
        raw: event.resource,
      },
    });
    expect(applyMembershipStatus).toHaveBeenCalledTimes(1);
    expect(applyMembershipStatus).toHaveBeenCalledWith(userId, 'active_paid', {
      paypalSubscriptionId: subscriptionId,
      paypalPayerId: 'SYNTHPAYER1',
      membershipSource: resolveMembershipSourceFromPlan('P-SYNTHETIC', 'active_paid'),
    });
    expect(eventUpsert).toHaveBeenCalledTimes(1);
    const stored = eventUpsert.mock.calls[0][0] as any;
    const payloadHash = crypto.createHash('sha256').update(rawBody, 'utf8').digest('hex');
    expect(stored.create).toEqual({
      eventId: 'WH-SYNTHETIC-1',
      eventType: 'BILLING.SUBSCRIPTION.ACTIVATED',
      payloadHash,
      processedAt: expect.any(Date),
      error: null,
      payload: event,
    });
    expect(stored.update).toMatchObject({ payload: event, error: null, payloadHash });
    expect(info).toHaveBeenCalledWith(
      '[paypal:webhook] subscription update',
      expect.objectContaining({ subscriptionId, userId }),
    );
  });

  it('leaves an event without any user id unhandled and stored as before', async () => {
    const { eventUpsert, subscriptionUpsert, userLookup } = stubPrisma(null);
    const event = activationEvent({});

    const { res } = await deliver(event);

    expect(res.json).toHaveBeenCalledWith({ ok: true, handled: false, duplicate: false });
    expect(subscriptionUpsert).not.toHaveBeenCalled();
    expect(userLookup).not.toHaveBeenCalled();
    expect(applyMembershipStatus).not.toHaveBeenCalled();
    const stored = eventUpsert.mock.calls[0][0] as any;
    expect(stored.create).toMatchObject({ processedAt: null, error: null, payload: event });
  });

  it('acknowledges an event for a deleted account without storing payer details', async () => {
    const { eventUpsert, subscriptionUpsert } = stubPrisma(null);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const event = activationEvent({ custom_id: userId });

    const { res, rawBody } = await deliver(event);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ ok: true }));
    expect(subscriptionUpsert).not.toHaveBeenCalled();
    expect(applyMembershipStatus).not.toHaveBeenCalled();

    expect(eventUpsert).toHaveBeenCalledTimes(1);
    const stored = eventUpsert.mock.calls[0][0] as any;
    const payloadHash = crypto.createHash('sha256').update(rawBody, 'utf8').digest('hex');
    const redacted = { redacted: 'account_not_found' };
    expect(stored.where).toEqual({ eventId: 'WH-SYNTHETIC-1' });
    expect(stored.create).toEqual({
      eventId: 'WH-SYNTHETIC-1',
      eventType: 'BILLING.SUBSCRIPTION.ACTIVATED',
      payloadHash,
      processedAt: expect.any(Date),
      error: null,
      payload: redacted,
    });
    expect(stored.update).toEqual({
      eventType: 'BILLING.SUBSCRIPTION.ACTIVATED',
      payloadHash,
      processedAt: expect.any(Date),
      error: null,
      payload: redacted,
    });
    const serialized = JSON.stringify(stored);
    expect(serialized).not.toContain('example.test');
    expect(serialized).not.toContain('SYNTHPAYER1');
    expect(serialized).not.toContain(userId);

    const lines = warn.mock.calls.map(([line]) => String(line));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({
      event: 'paypal.webhook.account_not_found',
      eventType: 'BILLING.SUBSCRIPTION.ACTIVATED',
      subscriptionId,
    });
  });
});
