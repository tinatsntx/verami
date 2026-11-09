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
    ruleOutcome: null,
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
  vi.spyOn(prisma, '$queryRaw').mockResolvedValue([{ id: stakeId }]);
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

  it.each(['PENDING', 'missing amount', 'multiple', 'missing status', 'duplicate id'])(
    'releases an ineligible order with %s authorizations',
    async (variant) => {
      stake.counterpartOptIn = false;
      const auths = structuredClone(
        providerAuthorization.purchase_units[0].payments.authorizations,
      );
      if (variant === 'PENDING') auths[0].status = 'PENDING';
      if (variant === 'missing amount') delete auths[0].amount;
      if (variant === 'missing status') delete auths[0].status;
      if (variant === 'multiple') auths.push({ id: 'AUTH2', status: 'PENDING' });
      if (variant === 'duplicate id') auths.push(structuredClone(auths[0]));
      providerOrder.purchase_units[0].payments = { authorizations: auths };
      await request(appFor()).post(path()).send({}).expect(400);
      expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
      expect(paypal.voidAuthorization).toHaveBeenCalledTimes(variant === 'multiple' ? 2 : 1);
      if (variant === 'multiple') expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH2');
      expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'authorization_voided' });
      expect(vi.mocked(emitStakeStatusChanged).mock.calls[0][1]).toMatchObject({
        status: 'failed',
        previousStatus: 'pending',
      });
      expect(paypal.authorizeOrder).not.toHaveBeenCalled();
    },
  );

  it('releases an authorized opted-out stake and emits its failed transition', async () => {
    stake.status = 'authorized';
    stake.paypalAuthorizationId = 'AUTH1';
    stake.initiatorOptIn = false;
    providerOrder.purchase_units[0].payments = structuredClone(
      providerAuthorization.purchase_units[0].payments,
    );
    await request(appFor()).post(path()).send({}).expect(400);
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'authorization_voided' });
    expect(vi.mocked(emitStakeStatusChanged).mock.calls[0][1]).toMatchObject({
      status: 'failed',
      previousStatus: 'authorized',
    });
  });

  it('releases every distinct authorization even when a different id was already saved', async () => {
    stake.status = 'failed';
    stake.ruleOutcome = 'cancelled';
    stake.paypalAuthorizationId = 'AUTH1';
    providerOrder.purchase_units[0].payments = {
      authorizations: [
        { id: 'AUTH1', status: 'VOIDED' },
        { id: 'AUTH2', status: 'PENDING' },
        { id: 'AUTH3', status: 'CREATED' },
      ],
    };
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).toHaveBeenCalledTimes(2);
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH2');
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH3');
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'cancelled' });
    expect(emitStakeStatusChanged).not.toHaveBeenCalled();
  });

  it('retains state after a partial cleanup failure and finishes all holds on retry', async () => {
    stake.status = 'authorized';
    stake.counterpartOptIn = false;
    stake.paypalAuthorizationId = 'AUTH1';
    const auths = [
      { id: 'AUTH1', status: 'CREATED' },
      { id: 'AUTH2', status: 'PENDING' },
    ];
    providerOrder.purchase_units[0].payments = { authorizations: auths };
    vi.mocked(paypal.voidAuthorization)
      .mockImplementationOnce(async () => {
        auths[0].status = 'VOIDED';
      })
      .mockRejectedValueOnce(new Error('synthetic outage'));
    const app = appFor();
    const failed = await request(app).post(path()).send({}).expect(503);
    expect(failed.body.error).toBe('authorization_cleanup_required');
    expect(stake.status).toBe('authorized');
    expect(emitStakeStatusChanged).not.toHaveBeenCalled();
    await request(app).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).toHaveBeenNthCalledWith(3, 'AUTH2');
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'authorization_voided' });
    expect(emitStakeStatusChanged).toHaveBeenCalledTimes(1);
  });

  it('does not void terminal authorizations or malformed provider ids', async () => {
    stake.status = 'failed';
    providerOrder.purchase_units[0].payments = {
      authorizations: [
        ...['VOIDED', 'CAPTURED', 'DENIED', 'EXPIRED'].map((status, i) => ({
          id: 'AUTH' + i,
          status,
        })),
        { id: 'bad/id', status: 'CREATED' },
        { status: 'PENDING' },
      ],
    };
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
    expect(emitStakeStatusChanged).not.toHaveBeenCalled();
  });

  it('checks renewed authorization eligibility under the cleanup lock before voiding', async () => {
    stake.status = 'authorized';
    stake.counterpartOptIn = false;
    stake.paypalAuthorizationId = 'AUTH1';
    providerOrder.purchase_units[0].payments = structuredClone(
      providerAuthorization.purchase_units[0].payments,
    );
    vi.mocked(prisma.$queryRaw).mockImplementationOnce(() => {
      // Another opt-in write completed before this transaction acquired its lock.
      stake.counterpartOptIn = true;
      return Promise.resolve([{ id: stakeId }]) as any;
    });
    await request(appFor()).post(path()).send({}).expect(400);
    expect(prisma.$queryRaw).toHaveBeenCalled();
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
    expect(stake.status).toBe('authorized');
    await request(appFor()).post(path()).send({}).expect(200);
  });

  it('cannot accept a renewed opt-in while an authorized cleanup is in flight', async () => {
    stake.status = 'authorized';
    stake.paypalAuthorizationId = 'AUTH1';
    stake.counterpartOptIn = false;
    providerOrder.purchase_units[0].payments = structuredClone(
      providerAuthorization.purchase_units[0].payments,
    );
    vi.mocked(paypal.voidAuthorization).mockImplementationOnce(async () => {
      expect(stake.status).toBe('authorized');
      expect(stake.ruleOutcome).toBe('authorization_cleanup_required');
      stake.counterpartOptIn = true;
      // Simulate a second request after cleanup has released its short DB lock.
      const retry = await request(appFor()).post(path()).send({});
      expect(retry.status).toBe(409);
      expect(retry.body.error).toBe('authorization_voided');
    });
    await request(appFor()).post(path()).send({}).expect(400);
    expect(stake.status).toBe('failed');
    expect(emitStakeStatusChanged).toHaveBeenCalledTimes(1);
    expect(paypal.authorizeOrder).not.toHaveBeenCalled();
  });

  it('rechecks a concurrent cleanup claim before returning authorized success', async () => {
    stake.status = 'authorized';
    stake.paypalAuthorizationId = 'AUTH1';
    providerOrder.purchase_units[0].payments = structuredClone(
      providerAuthorization.purchase_units[0].payments,
    );
    vi.mocked(paypal.getOrder).mockImplementationOnce(async () => {
      stake.ruleOutcome = 'authorization_cleanup_required';
      return structuredClone(providerOrder);
    });
    await request(appFor()).post(path()).send({}).expect(409);
    expect(stake.status).toBe('authorized');
    expect(paypal.authorizeOrder).not.toHaveBeenCalled();
  });

  it('uses durable cleanup when a pending request loses to an authorized opted-out stake', async () => {
    vi.mocked(paypal.authorizeOrder).mockImplementationOnce(async () => {
      providerOrder.purchase_units[0].payments = structuredClone(
        providerAuthorization.purchase_units[0].payments,
      );
      stake.status = 'authorized';
      stake.paypalAuthorizationId = 'AUTH1';
      stake.counterpartOptIn = false;
      return structuredClone(providerAuthorization);
    });
    vi.mocked(paypal.voidAuthorization).mockImplementationOnce(async () => {
      expect(stake.ruleOutcome).toBe('authorization_cleanup_required');
      stake.counterpartOptIn = true;
    });
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'authorization_voided' });
  });

  it('keeps order ownership checks on the ineligible cleanup path', async () => {
    stake.counterpartOptIn = false;
    providerOrder.purchase_units[0].payments = structuredClone(
      providerAuthorization.purchase_units[0].payments,
    );
    providerOrder.purchase_units[0].custom_id = 'other-stake';
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
    vi.mocked(prisma.dateStake.findFirst).mockResolvedValueOnce({ id: 'other-stake' } as never);
    const reused = await request(appFor()).post(path()).send({}).expect(409);
    expect(reused.body.error).toBe('paypal_order_reused');
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
  });

  it.each(['released_one', 'released_both'])(
    'preserves the retained hold for %s completion outcomes',
    async (status) => {
      stake.status = status;
      stake.ruleOutcome = 'one_show';
      stake.paypalAuthorizationId = 'AUTH1';
      providerOrder.purchase_units[0].payments = structuredClone(
        providerAuthorization.purchase_units[0].payments,
      );
      await request(appFor()).post(path()).send({}).expect(409);
      expect(paypal.getOrder).not.toHaveBeenCalled();
      expect(paypal.voidAuthorization).not.toHaveBeenCalled();
      expect(stake).toMatchObject({
        status,
        ruleOutcome: 'one_show',
        paypalAuthorizationId: 'AUTH1',
      });
    },
  );

  it('preserves a completion outcome that wins before cleanup claims the hold', async () => {
    stake.counterpartOptIn = false;
    providerOrder.purchase_units[0].payments = structuredClone(
      providerAuthorization.purchase_units[0].payments,
    );
    vi.mocked(paypal.getOrder).mockImplementationOnce(async () => {
      stake.status = 'released_both';
      stake.ruleOutcome = 'one_show';
      stake.paypalAuthorizationId = 'AUTH1';
      return structuredClone(providerOrder);
    });
    await request(appFor()).post(path()).send({}).expect(400);
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
    expect(stake).toMatchObject({ status: 'released_both', ruleOutcome: 'one_show' });
  });

  it.each([null, 'AUTH1'])(
    'does not void a retained hold when authorization loses to completion (saved id: %s)',
    async (savedId) => {
      vi.mocked(paypal.authorizeOrder).mockImplementationOnce(async () => {
        stake.status = 'released_both';
        stake.ruleOutcome = 'one_show';
        stake.paypalAuthorizationId = savedId;
        return structuredClone(providerAuthorization);
      });
      await request(appFor()).post(path()).send({}).expect(409);
      expect(paypal.voidAuthorization).not.toHaveBeenCalled();
      expect(stake).toMatchObject({ status: 'released_both', ruleOutcome: 'one_show' });
    },
  );

  it('preserves the one_show hold through the actual completion and authorization retry routes', async () => {
    stake.status = 'authorized';
    stake.paypalAuthorizationId = 'AUTH1';
    providerOrder.purchase_units[0].payments = structuredClone(
      providerAuthorization.purchase_units[0].payments,
    );
    await request(appFor())
      .post(`/api/date-stakes/${stakeId}/complete`)
      .send({ bothShow: false, noShowUserId: partner })
      .expect(200);
    expect(stake).toMatchObject({ status: 'released_both', ruleOutcome: 'one_show' });
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
    expect(stake).toMatchObject({ status: 'released_both', ruleOutcome: 'one_show' });
  });

  it('rejects completion after cleanup owns the hold, including after the void finishes', async () => {
    stake.status = 'authorized';
    stake.counterpartOptIn = false;
    stake.paypalAuthorizationId = 'AUTH1';
    providerOrder.purchase_units[0].payments = structuredClone(
      providerAuthorization.purchase_units[0].payments,
    );
    vi.mocked(paypal.voidAuthorization).mockImplementationOnce(async () => {
      await request(appFor())
        .post(`/api/date-stakes/${stakeId}/complete`)
        .send({ bothShow: false, noShowUserId: partner })
        .expect(409);
      expect(stake.status).toBe('authorized');
      expect(stake.ruleOutcome).toBe('authorization_cleanup_required');
    });
    await request(appFor()).post(path()).send({}).expect(400);
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'authorization_voided' });
    await request(appFor())
      .post(`/api/date-stakes/${stakeId}/complete`)
      .send({ bothShow: false, noShowUserId: partner })
      .expect(409);
    await request(appFor()).post(`${prefix}/${stakeId}/confirm-show`).send({}).expect(409);
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'authorization_voided' });
  });

  it('claims pending fallback cleanup before allowing completion to race its void', async () => {
    providerAuthorization.purchase_units[0].payments.authorizations[0].amount.value = '0.01';
    vi.mocked(paypal.voidAuthorization).mockImplementationOnce(async () => {
      expect(stake.ruleOutcome).toBe('authorization_cleanup_required');
      await request(appFor())
        .post(`/api/date-stakes/${stakeId}/complete`)
        .send({ bothShow: false, noShowUserId: partner })
        .expect(409);
      expect(stake.status).toBe('pending');
    });
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'authorization_voided' });
  });

  it('preserves cancelled state when completion races its outstanding hold cleanup', async () => {
    stake.status = 'failed';
    stake.ruleOutcome = 'cancelled';
    stake.paypalAuthorizationId = 'AUTH1';
    providerOrder.purchase_units[0].payments = structuredClone(
      providerAuthorization.purchase_units[0].payments,
    );
    vi.mocked(paypal.voidAuthorization).mockImplementationOnce(async () => {
      await request(appFor())
        .post(`/api/date-stakes/${stakeId}/complete`)
        .send({ bothShow: false, noShowUserId: partner })
        .expect(409);
      await request(appFor()).post(`${prefix}/${stakeId}/confirm-show`).send({}).expect(409);
    });
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'cancelled' });
    expect(emitStakeStatusChanged).not.toHaveBeenCalled();
  });

  it.each(['both_show', 'grace_cancel'])(
    'rejects %s completion after cleanup has claimed the hold',
    async (ruleOutcome) => {
      stake.status = 'authorized';
      stake.counterpartOptIn = false;
      stake.paypalAuthorizationId = 'AUTH1';
      providerOrder.purchase_units[0].payments = structuredClone(
        providerAuthorization.purchase_units[0].payments,
      );
      vi.mocked(paypal.voidAuthorization).mockImplementationOnce(async () => {
        expect(stake.ruleOutcome).toBe('authorization_cleanup_required');
        await request(appFor())
          .post(`/api/date-stakes/${stakeId}/complete`)
          .send(ruleOutcome === 'both_show' ? { bothShow: true } : { grace: true })
          .expect(409);
        expect(stake).toMatchObject({
          status: 'authorized',
          ruleOutcome: 'authorization_cleanup_required',
        });
      });
      await request(appFor()).post(path()).send({}).expect(400);
      expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
      expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'authorization_voided' });
    },
  );

  it.each(['both_show', 'grace_cancel'])(
    'releases a late authorization after %s completion',
    async (ruleOutcome) => {
      vi.mocked(paypal.authorizeOrder).mockImplementationOnce(async () => {
        await request(appFor())
          .post(`/api/date-stakes/${stakeId}/complete`)
          .send(ruleOutcome === 'both_show' ? { bothShow: true } : { grace: true })
          .expect(200);
        expect(stake.paypalAuthorizationId).toBeNull();
        providerOrder.purchase_units[0].payments = structuredClone(
          providerAuthorization.purchase_units[0].payments,
        );
        return structuredClone(providerAuthorization);
      });
      await request(appFor()).post(path()).send({}).expect(409);
      expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
      expect(stake).toMatchObject({
        status: 'released_both',
        ruleOutcome,
        paypalAuthorizationId: 'AUTH1',
      });
    },
  );

  it.each(['both_show', 'grace_cancel'])(
    'retries late-hold cleanup for a completed %s outcome',
    async (ruleOutcome) => {
      stake.status = 'released_both';
      stake.ruleOutcome = ruleOutcome;
      providerOrder.purchase_units[0].payments = {
        authorizations: [{ id: 'AUTH1', status: 'PENDING' }],
      };
      vi.mocked(paypal.voidAuthorization).mockRejectedValueOnce(new Error('synthetic outage'));
      await request(appFor()).post(path()).send({}).expect(503);
      expect(stake).toMatchObject({ status: 'released_both', ruleOutcome });
      await request(appFor()).post(path()).send({}).expect(409);
      expect(paypal.voidAuthorization).toHaveBeenCalledTimes(2);
      expect(stake).toMatchObject({ status: 'released_both', ruleOutcome });
      expect(emitStakeStatusChanged).not.toHaveBeenCalled();
    },
  );

  it.each([null, 'both_show', 'grace_cancel'])(
    'retains released_one independently of its %s outcome',
    async (ruleOutcome) => {
      stake.status = 'released_one';
      stake.ruleOutcome = ruleOutcome;
      await request(appFor()).post(path()).send({}).expect(409);
      expect(paypal.voidAuthorization).not.toHaveBeenCalled();
      expect(stake).toMatchObject({ status: 'released_one', ruleOutcome });
    },
  );

  it.each(['PENDING', 'PENDING_REVIEW'])(
    'keeps the explicit fail-safe void disposition for an opted-in %s hold',
    async (status) => {
      providerAuthorization.purchase_units[0].payments.authorizations[0].status = status;
      const response = await request(appFor()).post(path()).send({}).expect(409);
      expect(response.body.error).toBe('paypal_authorization_mismatch');
      expect(paypal.voidAuthorization).toHaveBeenCalledTimes(1);
      expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
      expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'authorization_voided' });
    },
  );

  it('releases every rejected opted-in hold, and cancel retries a partial failure', async () => {
    const auths = providerAuthorization.purchase_units[0].payments.authorizations;
    auths.push({ id: 'AUTH2', status: 'PENDING' });
    vi.mocked(paypal.voidAuthorization).mockImplementation(async (id) => {
      if (id === 'AUTH1')
        providerOrder.purchase_units[0].payments.authorizations[0].status = 'VOIDED';
      if (id === 'AUTH2') throw new Error('synthetic outage');
    });
    await request(appFor()).post(path()).send({}).expect(503);
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH2');
    expect(stake).toMatchObject({
      status: 'pending',
      ruleOutcome: 'authorization_cleanup_required',
    });
    vi.mocked(paypal.voidAuthorization).mockClear().mockResolvedValue(undefined);
    await request(appFor()).post(`${prefix}/${stakeId}/cancel`).send({}).expect(200);
    expect(paypal.voidAuthorization).toHaveBeenCalledTimes(1);
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH2');
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'cancelled' });
  });

  it('cancel discovers all bound holds without a saved authorization id', async () => {
    providerOrder.purchase_units[0].payments = {
      authorizations: [
        { id: 'AUTH1', status: 'PENDING' },
        { id: 'AUTH2', status: 'CREATED' },
      ],
    };
    await request(appFor()).post(`${prefix}/${stakeId}/cancel`).send({}).expect(200);
    expect(paypal.voidAuthorization).toHaveBeenCalledTimes(2);
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH2');
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'cancelled' });
  });

  it('cancel exposes a cleanup failure and retries every remaining hold', async () => {
    providerOrder.purchase_units[0].payments = {
      authorizations: [
        { id: 'AUTH1', status: 'CREATED' },
        { id: 'AUTH2', status: 'PENDING' },
      ],
    };
    vi.mocked(paypal.voidAuthorization).mockRejectedValueOnce(new Error('synthetic outage'));
    const response = await request(appFor())
      .post(`${prefix}/${stakeId}/cancel`)
      .send({})
      .expect(503);
    expect(response.body.error.code).toBe('AUTHORIZATION_CLEANUP_REQUIRED');
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'cancelled' });
    await request(appFor()).post(`${prefix}/${stakeId}/cancel`).send({}).expect(200);
    expect(paypal.voidAuthorization).toHaveBeenNthCalledWith(2, 'AUTH1');
    expect(paypal.voidAuthorization).toHaveBeenNthCalledWith(3, 'AUTH2');
  });

  it('reconciles every rejected hold after a lost authorization response', async () => {
    vi.mocked(paypal.authorizeOrder).mockImplementationOnce(async () => {
      providerOrder.purchase_units[0].payments = {
        authorizations: [
          { id: 'AUTH1', status: 'PENDING' },
          { id: 'AUTH2', status: 'CREATED' },
        ],
      };
      throw new Error('synthetic response loss');
    });
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).toHaveBeenCalledTimes(2);
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH2');
    expect(stake).toMatchObject({ status: 'failed', ruleOutcome: 'authorization_voided' });
  });

  it.each([null, 'unknown_outcome', 'cancelled'])(
    'rejects an ambiguous released_both outcome (%s) without provider calls',
    async (ruleOutcome) => {
      stake.status = 'released_both';
      stake.ruleOutcome = ruleOutcome;
      const response = await request(appFor()).post(path()).send({}).expect(409);
      expect(response.body.error).toBe('stake_not_pending');
      expect(paypal.getOrder).not.toHaveBeenCalled();
      expect(paypal.voidAuthorization).not.toHaveBeenCalled();
      expect(stake).toMatchObject({ status: 'released_both', ruleOutcome });
    },
  );

  it.each(['both_show', 'grace_cancel'])(
    'releases all holds when %s completion wins at cleanup lock acquisition',
    async (ruleOutcome) => {
      stake.counterpartOptIn = false;
      providerOrder.purchase_units[0].payments = {
        authorizations: [
          { id: 'AUTH1', status: 'PENDING' },
          { id: 'AUTH2', status: 'CREATED' },
        ],
      };
      vi.mocked(prisma.$queryRaw).mockImplementationOnce(() => {
        stake.status = 'released_both';
        stake.ruleOutcome = ruleOutcome;
        return Promise.resolve([{ id: stakeId }]) as any;
      });
      await request(appFor()).post(path()).send({}).expect(400);
      expect(paypal.voidAuthorization).toHaveBeenCalledTimes(2);
      expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
      expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH2');
      expect(stake).toMatchObject({ status: 'released_both', ruleOutcome });
      expect(emitStakeStatusChanged).not.toHaveBeenCalled();
    },
  );

  it.each(['one_show', null, 'unknown_outcome'])(
    'preserves completed %s holds that win at the rejection cleanup lock',
    async (ruleOutcome) => {
      providerAuthorization.purchase_units[0].payments.authorizations.push({
        id: 'AUTH2',
        status: 'PENDING',
      });
      vi.mocked(prisma.$queryRaw).mockImplementationOnce(() => {
        stake.status = 'released_both';
        stake.ruleOutcome = ruleOutcome;
        return Promise.resolve([{ id: stakeId }]) as any;
      });
      await request(appFor()).post(path()).send({}).expect(409);
      expect(paypal.voidAuthorization).not.toHaveBeenCalled();
      expect(stake).toMatchObject({ status: 'released_both', ruleOutcome });
    },
  );

  it.each(['one_show', null, 'unknown_outcome'])(
    'cancel preserves completed %s holds and cannot bypass release policy',
    async (ruleOutcome) => {
      stake.status = 'released_both';
      stake.ruleOutcome = ruleOutcome;
      stake.paypalAuthorizationId = 'AUTH1';
      await request(appFor()).post(`${prefix}/${stakeId}/cancel`).send({}).expect(409);
      expect(paypal.voidAuthorization).not.toHaveBeenCalled();
      expect(stake).toMatchObject({ status: 'released_both', ruleOutcome });
    },
  );

  it('cancellation rechecks a retained completion that wins the row lock', async () => {
    vi.mocked(prisma.$transaction).mockImplementationOnce((async (callback: any) => {
      stake.status = 'released_both';
      stake.ruleOutcome = 'one_show';
      return callback(prisma);
    }) as any);
    await request(appFor()).post(`${prefix}/${stakeId}/cancel`).send({}).expect(409);
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
    expect(stake).toMatchObject({ status: 'released_both', ruleOutcome: 'one_show' });
  });

  it.each(['both_show', 'grace_cancel'])(
    'cannot turn completed %s cleanup into a retained outcome during the void',
    async (ruleOutcome) => {
      stake.status = 'released_both';
      stake.ruleOutcome = ruleOutcome;
      providerOrder.purchase_units[0].payments = {
        authorizations: [
          { id: 'AUTH1', status: 'CREATED' },
          { id: 'AUTH2', status: 'PENDING' },
        ],
      };
      vi.mocked(paypal.voidAuthorization).mockImplementationOnce(async () => {
        await request(appFor()).post(`${prefix}/${stakeId}/confirm-show`).send({}).expect(409);
        await request(appFor())
          .post(`/api/date-stakes/${stakeId}/complete`)
          .send({ bothShow: false, noShowUserId: partner })
          .expect(409);
        await request(appFor()).post(`${prefix}/${stakeId}/cancel`).send({}).expect(409);
      });
      await request(appFor()).post(path()).send({}).expect(409);
      expect(paypal.voidAuthorization).toHaveBeenCalledTimes(2);
      expect(stake).toMatchObject({ status: 'released_both', ruleOutcome });
    },
  );

  it('a repeated complete cannot void an intentionally retained outcome', async () => {
    stake.status = 'released_both';
    stake.ruleOutcome = 'one_show';
    stake.paypalAuthorizationId = 'AUTH1';
    await request(appFor()).post(`${prefix}/${stakeId}/complete`).send({}).expect(409);
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
    expect(stake).toMatchObject({ status: 'released_both', ruleOutcome: 'one_show' });
  });

  it.each(['extra', 'different'])(
    'cleans rejected %s holds without voiding the committed authorization',
    async (variant) => {
      stake.status = 'authorized';
      stake.paypalAuthorizationId = 'AUTH1';
      const committed = {
        id: 'AUTH1',
        status: 'CREATED',
        amount: { value: '20.00', currency_code: 'USD' },
      };
      const extra = { ...committed, id: 'AUTH2' };
      providerOrder.purchase_units[0].payments = {
        authorizations: variant === 'extra' ? [committed, extra] : [extra],
      };
      await request(appFor()).post(path()).send({}).expect(409);
      expect(paypal.voidAuthorization).toHaveBeenCalledTimes(1);
      expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH2');
      expect(stake).toMatchObject({
        status: 'authorized',
        paypalAuthorizationId: 'AUTH1',
        ruleOutcome: null,
      });
      expect(emitStakeStatusChanged).not.toHaveBeenCalled();
    },
  );

  it('preserves a concurrently committed hold while releasing a rejected extra hold', async () => {
    providerAuthorization.purchase_units[0].payments.authorizations.push({
      id: 'AUTH2',
      status: 'PENDING',
    });
    vi.mocked(prisma.$queryRaw).mockImplementationOnce(() => {
      stake.status = 'authorized';
      stake.paypalAuthorizationId = 'AUTH1';
      return Promise.resolve([{ id: stakeId }]) as any;
    });
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).toHaveBeenCalledTimes(1);
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH2');
    expect(stake).toMatchObject({
      status: 'authorized',
      paypalAuthorizationId: 'AUTH1',
      ruleOutcome: null,
    });
  });

  it('completion sweeps every bound hold even without a saved authorization id', async () => {
    providerOrder.purchase_units[0].payments = {
      authorizations: [
        { id: 'AUTH1', status: 'CREATED' },
        { id: 'AUTH2', status: 'PENDING' },
      ],
    };
    await request(appFor()).post(`${prefix}/${stakeId}/complete`).send({}).expect(200);
    expect(paypal.voidAuthorization).toHaveBeenCalledTimes(2);
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
    expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH2');
    expect(stake).toMatchObject({ status: 'released_both', ruleOutcome: 'both_show' });
  });

  it('completion reports a failed release and retries the same final outcome without rewriting it', async () => {
    const auths = [
      { id: 'AUTH1', status: 'CREATED' },
      { id: 'AUTH2', status: 'PENDING' },
    ];
    providerOrder.purchase_units[0].payments = { authorizations: auths };
    vi.mocked(paypal.voidAuthorization)
      .mockImplementationOnce(async () => {
        auths[0].status = 'VOIDED';
      })
      .mockRejectedValueOnce(new Error('synthetic outage'));
    const failed = await request(appFor())
      .post(`${prefix}/${stakeId}/complete`)
      .send({})
      .expect(503);
    expect(failed.body.error.code).toBe('AUTHORIZATION_CLEANUP_REQUIRED');
    expect(failed.body.error.message).toContain('Retry this Date Stake request');
    expect(recordMatchRankingOutcomeForUsers).toHaveBeenCalledTimes(
      prefix === '/api/date-stakes' ? 1 : 0,
    );
    const completed = structuredClone(stake);
    const events = vi.mocked(emitStakeStatusChanged).mock.calls.length;
    await request(appFor()).post(`${prefix}/${stakeId}/complete`).send({}).expect(200);
    expect(paypal.voidAuthorization).toHaveBeenNthCalledWith(3, 'AUTH2');
    expect(stake).toEqual(completed);
    expect(recordMatchRankingOutcomeForUsers).toHaveBeenCalledTimes(
      prefix === '/api/date-stakes' ? 1 : 0,
    );
    expect(emitStakeStatusChanged).toHaveBeenCalledTimes(events);
    expect(stake).toMatchObject({ status: 'released_both', ruleOutcome: 'both_show' });
  });

  it('grace completion retries release failures and preserves its final policy outcome', async () => {
    providerOrder.purchase_units[0].payments = {
      authorizations: [
        { id: 'AUTH1', status: 'PENDING' },
        { id: 'AUTH2', status: 'CREATED' },
      ],
    };
    vi.mocked(paypal.voidAuthorization).mockRejectedValueOnce(new Error('synthetic outage'));
    const complete = `/api/date-stakes/${stakeId}/complete`;
    await request(appFor()).post(complete).send({ grace: true }).expect(503);
    expect(stake).toMatchObject({ status: 'released_both', ruleOutcome: 'grace_cancel' });
    await request(appFor()).post(complete).send({ bothShow: true }).expect(409);
    expect(paypal.voidAuthorization).toHaveBeenCalledTimes(1);
    await request(appFor()).post(complete).send({ grace: true }).expect(200);
    expect(paypal.voidAuthorization).toHaveBeenNthCalledWith(2, 'AUTH1');
    expect(paypal.voidAuthorization).toHaveBeenNthCalledWith(3, 'AUTH2');
    expect(stake).toMatchObject({ status: 'released_both', ruleOutcome: 'grace_cancel' });
  });

  it('late-hold cleanup tells clients to retry authorization, not cancel a final stake', async () => {
    vi.mocked(paypal.authorizeOrder).mockImplementationOnce(async () => {
      stake.status = 'released_both';
      stake.ruleOutcome = 'both_show';
      return structuredClone(providerAuthorization);
    });
    vi.mocked(paypal.voidAuthorization).mockRejectedValueOnce(new Error('synthetic outage'));
    const failed = await request(appFor()).post(path()).send({}).expect(503);
    expect(failed.body.message).toContain('Retry this Date Stake authorization');
    expect(failed.body.message).not.toContain('Cancel');
    providerOrder.purchase_units[0].payments = structuredClone(
      providerAuthorization.purchase_units[0].payments,
    );
    await request(appFor()).post(path()).send({}).expect(409);
    expect(paypal.voidAuthorization).toHaveBeenCalledTimes(2);
    expect(stake).toMatchObject({ status: 'released_both', ruleOutcome: 'both_show' });
  });

  it.each(['cancel', 'complete'])(
    'releases only a verified saved legacy authorization on %s',
    async (action) => {
      stake.status = 'authorized';
      stake.paypalAuthorizationId = 'AUTH1';
      delete providerOrder.purchase_units[0].custom_id;
      providerOrder.purchase_units[0].payments = {
        authorizations: [
          { id: 'AUTH1', status: 'PENDING' },
          { id: 'AUTH2', status: 'CREATED' },
        ],
      };
      await request(appFor()).post(`${prefix}/${stakeId}/${action}`).send({}).expect(200);
      expect(paypal.voidAuthorization).toHaveBeenCalledTimes(1);
      expect(paypal.voidAuthorization).toHaveBeenCalledWith('AUTH1');
      expect(paypal.authorizeOrder).not.toHaveBeenCalled();
      expect(stake.paypalAuthorizationId).toBe('AUTH1');
      expect(stake.status).toBe(action === 'cancel' ? 'failed' : 'released_both');
    },
  );

  it('retries a saved legacy release after provider failure without changing final outcome', async () => {
    stake.status = 'authorized';
    stake.paypalAuthorizationId = 'AUTH1';
    delete providerOrder.purchase_units[0].custom_id;
    providerOrder.purchase_units[0].payments = {
      authorizations: [{ id: 'AUTH1', status: 'CREATED' }],
    };
    vi.mocked(paypal.voidAuthorization).mockRejectedValueOnce(new Error('synthetic outage'));
    await request(appFor()).post(`${prefix}/${stakeId}/complete`).send({}).expect(503);
    const completed = structuredClone(stake);
    await request(appFor()).post(`${prefix}/${stakeId}/complete`).send({}).expect(200);
    expect(stake).toEqual(completed);
    expect(paypal.voidAuthorization).toHaveBeenCalledTimes(2);
  });

  it.each([
    'foreign custom id',
    'wrong order',
    'wrong amount',
    'wrong auth amount',
    'missing saved id',
    'different auth',
    'reused auth',
  ])('does not release an unverified legacy reference: %s', async (variant) => {
    stake.status = 'authorized';
    stake.paypalAuthorizationId = 'AUTH1';
    delete providerOrder.purchase_units[0].custom_id;
    providerOrder.purchase_units[0].payments = {
      authorizations: [{ id: 'AUTH1', status: 'CREATED' }],
    };
    if (variant === 'foreign custom id') providerOrder.purchase_units[0].custom_id = 'other-stake';
    if (variant === 'wrong order') providerOrder.id = 'OTHERORDER';
    if (variant === 'wrong amount') providerOrder.purchase_units[0].amount.value = '0.01';
    if (variant === 'wrong auth amount')
      providerOrder.purchase_units[0].payments.authorizations[0].amount = {
        value: '0.01',
        currency_code: 'USD',
      };
    if (variant === 'missing saved id') stake.paypalAuthorizationId = null;
    if (variant === 'different auth')
      providerOrder.purchase_units[0].payments.authorizations[0].id = 'AUTH2';
    if (variant === 'reused auth')
      vi.mocked(prisma.dateStake.findFirst)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: 'other-stake' } as never);
    await request(appFor()).post(`${prefix}/${stakeId}/cancel`).send({}).expect(409);
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
    expect(paypal.authorizeOrder).not.toHaveBeenCalled();
  });

  it('never authorizes a legacy order lacking custom_id through the new acceptance path', async () => {
    delete providerOrder.purchase_units[0].custom_id;
    const response = await request(appFor()).post(path()).send({}).expect(409);
    expect(response.body.error).toBe('paypal_order_mismatch');
    expect(paypal.authorizeOrder).not.toHaveBeenCalled();
    expect(paypal.voidAuthorization).not.toHaveBeenCalled();
    expect(stake.paypalAuthorizationId).toBeNull();
  });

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
