import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { router as dateStakes } from './dateStakes';
import { router as stakes } from './stakes';
import { prisma } from '../db/prisma';
import * as paypal from '../paypal/stakeClient';
import { emitStakeStatusChanged } from '../services/domainEvents';
import { recordMatchRankingOutcomeForUsers } from '../services/matchOutcomeTracking';
import { errorHandler } from '../middleware/errors';

vi.mock('../middleware/requireBasicIdentity', () => ({
  requireBasicIdentity: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock('../paypal/stakeClient', () => ({
  createHold: vi.fn(),
  getOrder: vi.fn(),
  authorizeOrder: vi.fn(),
  getApprovalLink: vi.fn(),
  voidAuthorization: vi.fn(),
}));
vi.mock('../services/domainEvents', () => ({ emitStakeStatusChanged: vi.fn() }));
vi.mock('../services/matchOutcomeTracking', () => ({ recordMatchRankingOutcomeForUsers: vi.fn() }));

const owner = '10000000-0000-4000-8000-000000000001';
const partner = '10000000-0000-4000-8000-000000000002';
const stakeId = '20000000-0000-4000-8000-000000000001';
let stake: any;
let providerOrder: any;
let providerAuthorization: any;

function appFor(subject = owner) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: subject };
    next();
  });
  app.use('/api/date-stakes', dateStakes);
  app.use('/api/stakes', stakes);
  app.use(errorHandler({ error: vi.fn() }));
  return app;
}

beforeEach(() => {
  stake = {
    id: stakeId,
    matchId: 'synthetic-match',
    initiatorId: owner,
    counterpartId: partner,
    amountCents: 2000,
    currency: 'USD',
    status: 'pending',
    initiatorOptIn: true,
    counterpartOptIn: true,
    paypalOrderId: 'ORDER1',
    paypalAuthorizationId: null,
  };
  providerOrder = {
    id: 'ORDER1',
    intent: 'AUTHORIZE',
    status: 'APPROVED',
    purchase_units: [{ custom_id: stakeId, amount: { value: '20.00', currency_code: 'USD' } }],
    links: [{ rel: 'approve', href: 'https://example.test/approve' }],
  };
  providerAuthorization = {
    id: 'ORDER1',
    status: 'COMPLETED',
    purchase_units: [
      {
        payments: {
          authorizations: [
            { id: 'AUTH1', status: 'CREATED', amount: { value: '20.00', currency_code: 'USD' } },
          ],
        },
      },
    ],
  };
  vi.mocked(paypal.createHold).mockImplementation(async () => ({
    id: 'ORDER1',
    status: 'CREATED',
    links: providerOrder.links,
  }));
  vi.mocked(paypal.getOrder).mockImplementation(async () => structuredClone(providerOrder));
  vi.mocked(paypal.authorizeOrder).mockImplementation(async () => {
    providerOrder.purchase_units[0].payments = structuredClone(
      providerAuthorization.purchase_units[0].payments,
    );
    providerOrder.status = 'COMPLETED';
    return structuredClone(providerAuthorization);
  });
  vi.mocked(paypal.getApprovalLink).mockImplementation((order) => order.links?.[0]?.href ?? null);
  vi.mocked(paypal.voidAuthorization).mockResolvedValue(undefined);
  vi.spyOn(prisma.dateStake, 'findUnique').mockImplementation(
    () => Promise.resolve(structuredClone(stake)) as any,
  );
  vi.spyOn(prisma.dateStake, 'findUniqueOrThrow').mockImplementation(
    () => Promise.resolve(structuredClone(stake)) as any,
  );
  vi.spyOn(prisma.dateStake, 'findFirst').mockResolvedValue(null);
  vi.spyOn(prisma.dateStake, 'updateMany').mockImplementation((args: any) => {
    if (!Object.entries(args.where).every(([key, value]) => stake[key] === value))
      return Promise.resolve({ count: 0 }) as any;
    Object.assign(stake, args.data);
    return Promise.resolve({ count: 1 }) as any;
  });
  vi.spyOn(prisma.dateStake, 'update').mockImplementation((args: any) => {
    Object.assign(stake, args.data);
    return Promise.resolve(structuredClone(stake)) as any;
  });
  vi.spyOn(prisma, '$transaction').mockImplementation((async (callback: any) => {
    const before = structuredClone(stake);
    try {
      return await callback(prisma);
    } catch (error) {
      stake = before;
      throw error;
    }
  }) as any);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(['/api/date-stakes', '/api/stakes'])('%s payment object binding', (prefix) => {
  const path = () => `${prefix}/${stakeId}/authorize-paypal`;

  it('rejects caller substitution before creating or authorizing an order', async () => {
    stake.paypalOrderId = null;
    await request(appFor()).post(path()).send({ orderId: 'FOREIGNORDER' }).expect(409);
    expect(paypal.createHold).not.toHaveBeenCalled();
    expect(paypal.authorizeOrder).not.toHaveBeenCalled();
    expect(stake.status).toBe('pending');
  });

  it('rejects a callback for a different stored order', async () => {
    await request(appFor()).post(path()).send({ orderId: 'FOREIGNORDER' }).expect(409);
    expect(paypal.getOrder).not.toHaveBeenCalled();
  });

  it('preserves server creation, approval, callback and idempotent retry', async () => {
    stake.paypalOrderId = null;
    const app = appFor();
    const created = await request(app).post(path()).send({ userId: owner }).expect(200);
    expect(created.body).toMatchObject({ orderId: 'ORDER1', requiresApproval: true });
    expect(paypal.createHold).toHaveBeenCalledWith(
      2000,
      'USD',
      expect.objectContaining({ customId: stakeId, requestId: `date-stake:${stakeId}` }),
    );
    expect(stake.paypalOrderId).toBe('ORDER1');
    expect(paypal.authorizeOrder).not.toHaveBeenCalled();
    const authorized = await request(app)
      .post(path())
      .send({ orderId: 'ORDER1', payerId: 'chosen-wallet' })
      .expect(200);
    expect(authorized.body.authorizationId).toBe('AUTH1');
    await request(app).post(path()).send({ orderId: 'ORDER1' }).expect(200);
    expect(paypal.authorizeOrder).toHaveBeenCalledTimes(1);
    expect(emitStakeStatusChanged).toHaveBeenCalledTimes(1);
    expect(recordMatchRankingOutcomeForUsers).toHaveBeenCalledTimes(1);
  });

  it.each(['failed', 'released_one', 'released_both'])(
    'cannot revive %s stakes',
    async (status) => {
      stake.status = status;
      await request(appFor()).post(path()).send({}).expect(409);
      expect(paypal.authorizeOrder).not.toHaveBeenCalled();
      expect(stake.status).toBe(status);
    },
  );

  it('requires membership in the stake and both opt-ins', async () => {
    await request(appFor('other-member')).post(path()).send({}).expect(404);
    stake.counterpartOptIn = false;
    await request(appFor()).post(path()).send({}).expect(400);
    expect(paypal.authorizeOrder).not.toHaveBeenCalled();
  });

  it.each([
    'wrong id',
    'capture intent',
    'wrong stake',
    'wrong currency',
    'wrong amount',
    'exponent',
    'extra decimals',
    'extra units',
    'missing amount',
  ])('rejects provider order with %s before authorization', async (variant) => {
    const unit = providerOrder.purchase_units[0];
    if (variant === 'wrong id') providerOrder.id = 'FOREIGNORDER';
    if (variant === 'capture intent') providerOrder.intent = 'CAPTURE';
    if (variant === 'wrong stake') unit.custom_id = 'other-stake';
    if (variant === 'wrong currency') unit.amount.currency_code = 'EUR';
    if (variant === 'wrong amount') unit.amount.value = '0.01';
    if (variant === 'exponent') unit.amount.value = '2e1';
    if (variant === 'extra decimals') unit.amount.value = '20.000';
    if (variant === 'extra units') providerOrder.purchase_units.push(structuredClone(unit));
    if (variant === 'missing amount') delete unit.amount;
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.authorizeOrder).not.toHaveBeenCalled();
    expect(stake.status).toBe('pending');
  });

  it.each([
    'no authorizations',
    'wrong amount',
    'wrong currency',
    'voided',
    'extra authorizations',
    'wrong order',
  ])('does not treat %s as a successful authorization', async (variant) => {
    const auths = providerAuthorization.purchase_units[0].payments.authorizations;
    if (variant === 'no authorizations') auths.length = 0;
    if (variant === 'wrong amount') auths[0].amount.value = '0.01';
    if (variant === 'wrong currency') auths[0].amount.currency_code = 'EUR';
    if (variant === 'voided') auths[0].status = 'VOIDED';
    if (variant === 'extra authorizations') auths.push(structuredClone(auths[0]));
    if (variant === 'wrong order') providerAuthorization.id = 'FOREIGNORDER';
    await request(appFor()).post(path()).send({}).expect(409);
    expect(stake.status).not.toBe('authorized');
    expect(recordMatchRankingOutcomeForUsers).not.toHaveBeenCalled();
  });

  it('retains cancellation and voids a concurrently authorized hold', async () => {
    vi.mocked(paypal.authorizeOrder).mockImplementation(async () => {
      stake.status = 'failed';
      stake.ruleOutcome = 'cancelled';
      return structuredClone(providerAuthorization);
    });
    await request(appFor()).post(path()).send({}).expect(409);
    expect(stake.status).toBe('failed');
    expect(stake.ruleOutcome).toBe('cancelled');
    expect(stake.paypalAuthorizationId).toBe('AUTH1');
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
    expect(recordMatchRankingOutcomeForUsers).not.toHaveBeenCalled();
  });

  it('keeps a reference when cleanup fails so cancellation can retry', async () => {
    vi.mocked(paypal.authorizeOrder).mockImplementation(async () => {
      stake.status = 'failed';
      return structuredClone(providerAuthorization);
    });
    vi.mocked(paypal.voidAuthorization).mockRejectedValueOnce(new Error('synthetic outage'));
    const app = appFor();
    await request(app).post(path()).send({}).expect(503);
    expect(stake.paypalAuthorizationId).toBe('AUTH1');
    await request(app).post(`${prefix}/${stakeId}/cancel`).send({}).expect(200);
    expect(paypal.voidAuthorization).toHaveBeenCalledTimes(2);
    expect(stake.status).toBe('failed');
  });

  it('cannot overwrite an order bound by a competing initial request', async () => {
    stake.paypalOrderId = null;
    vi.mocked(paypal.createHold).mockImplementation(async () => {
      stake.paypalOrderId = 'OTHERORDER';
      return { id: 'ORDER1', status: 'CREATED' };
    });
    await request(appFor()).post(path()).send({}).expect(409);
    expect(stake.paypalOrderId).toBe('OTHERORDER');
    expect(paypal.authorizeOrder).not.toHaveBeenCalled();
  });

  it('rejects an order already linked to another stake', async () => {
    vi.mocked(prisma.dateStake.findFirst).mockResolvedValueOnce({ id: 'other-stake' } as never);
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.getOrder).not.toHaveBeenCalled();
  });

  it('does not reuse or void another stake authorization', async () => {
    vi.mocked(prisma.dateStake.findFirst)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'other-stake' } as never);
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
    expect(stake.paypalAuthorizationId).toBeNull();
    expect(stake.status).toBe('pending');
  });

  it('does not void an authorization committed by a retry before cleanup claims it', async () => {
    vi.mocked(prisma.$transaction).mockRejectedValueOnce(
      new Error('synthetic transaction rollback'),
    );
    vi.mocked(prisma.dateStake.updateMany).mockImplementationOnce(() => {
      stake.status = 'authorized';
      stake.paypalAuthorizationId = 'AUTH1';
      return Promise.resolve({ count: 0 }) as any;
    });
    await request(appFor()).post(path()).send({}).expect(200);
    expect(stake.status).toBe('authorized');
    expect(stake.paypalAuthorizationId).toBe('AUTH1');
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
    expect(recordMatchRankingOutcomeForUsers).not.toHaveBeenCalled();
  });

  it('reconciles a lost authorization response that races cancellation', async () => {
    vi.mocked(paypal.authorizeOrder).mockImplementationOnce(async () => {
      providerOrder.purchase_units[0].payments = structuredClone(
        providerAuthorization.purchase_units[0].payments,
      );
      stake.status = 'failed';
      throw new Error('synthetic response loss');
    });
    await request(appFor()).post(path()).send({}).expect(409);
    expect(stake.status).toBe('failed');
    expect(stake.paypalAuthorizationId).toBe('AUTH1');
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
  });

  it('can retry reconciliation of a terminal stake after both provider responses are lost', async () => {
    vi.mocked(paypal.getOrder)
      .mockResolvedValueOnce(structuredClone(providerOrder))
      .mockRejectedValueOnce(new Error('synthetic lookup outage'));
    vi.mocked(paypal.authorizeOrder).mockImplementationOnce(async () => {
      providerOrder.purchase_units[0].payments = structuredClone(
        providerAuthorization.purchase_units[0].payments,
      );
      stake.status = 'failed';
      throw new Error('synthetic response loss');
    });
    const app = appFor();
    await request(app).post(path()).send({}).expect(503);
    expect(stake.paypalAuthorizationId).toBeNull();
    await request(app).post(path()).send({}).expect(409);
    expect(stake.status).toBe('failed');
    expect(stake.paypalAuthorizationId).toBe('AUTH1');
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
    expect(paypal.authorizeOrder).toHaveBeenCalledTimes(1);
  });
});

it('an opt-in edit cannot restore a stale pending state after cancellation', async () => {
  vi.mocked(prisma.dateStake.findUnique).mockImplementationOnce(() => {
    const snapshot = structuredClone(stake);
    stake.status = 'failed';
    return Promise.resolve(snapshot) as any;
  });
  await request(appFor())
    .post(`/api/date-stakes/${stakeId}/opt-in`)
    .send({ optIn: true })
    .expect(200);
  expect(stake.status).toBe('failed');
});
