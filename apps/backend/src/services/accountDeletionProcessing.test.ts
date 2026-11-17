import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./paypalClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./paypalClient')>()),
  getPaypalSubscriptionStatus: vi.fn(),
  cancelPaypalSubscription: vi.fn(),
}));

import { prisma } from '../db/prisma';
import {
  ACCOUNT_DELETION_POSTPONE_HOURS,
  SUBSCRIPTION_CANCEL_MAX_ATTEMPTS,
  cancelAccountDeletionRequest,
  fetchAccountDeletionState,
  processDueAccountDeletionRequests,
  processDueAccountDeletionRequestsDetailed,
  requestAccountDeletion,
  runAccountDeletionProcessingJob,
} from './accountDeletionService';
import * as emailPreferences from './emailPreferences';
import { PaypalApiError, cancelPaypalSubscription, getPaypalSubscriptionStatus } from './paypalClient';
import * as retention from './retentionOps';

const getStatus = vi.mocked(getPaypalSubscriptionStatus);
const cancel = vi.mocked(cancelPaypalSubscription);

const userId = '00000000-0000-0000-0000-0000000000c1';
const matchId = '00000000-0000-0000-0000-0000000000c3';
const requestId = 'synthetic-deletion-c1';
const existingMetadata = { deletedIdentityHash: 'synthetic-hash-c1', note: 'kept' };

type Order = string[];

// Fake transaction client: every delegate method resolves to an empty result unless
// `rows` supplies findMany rows; destructive calls are appended to `order`.
function fakeTx(order: Order, rows: Record<string, unknown[]> = {}) {
  const delegates = new Map<string, Record<string, any>>();
  const delegateFor = (name: string) => {
    if (!delegates.has(name)) {
      const methods: Record<string, any> = {};
      for (const method of [
        'findMany',
        'findUnique',
        'deleteMany',
        'delete',
        'update',
        'updateMany',
      ]) {
        methods[method] = vi.fn(async (args: any) => {
          if (method === 'findMany') return rows[name] ?? [];
          if (method === 'findUnique') return null;
          if (method !== 'update' || name !== 'accountDeletionRequest')
            order.push(`${name}.${method}`);
          if (method === 'deleteMany' || method === 'updateMany') return { count: 0 };
          return { id: `${name}-synthetic`, ...(args?.data ?? {}) };
        });
      }
      delegates.set(name, methods);
    }
    return delegates.get(name)!;
  };
  const tx: any = new Proxy(
    {},
    {
      get(_target, prop: string) {
        if (prop === '$queryRaw') return async () => [{ id: userId }];
        if (prop === 'then') return undefined;
        return delegateFor(prop);
      },
    },
  );
  tx.accountDeletionRequest.findUnique.mockResolvedValue({
    userId,
    status: 'pending',
    metadata: existingMetadata,
  });
  tx.user.findUnique.mockResolvedValue({ email: 'Member-c1@Example.test' });
  return tx;
}

// The pre-transaction reads (request, stakes, subscriptions) use the base client; route them to
// the same fake rows. `events` records PayPal calls and the transaction start in order.
function routeBaseReadsTo(tx: any, events: string[]) {
  const reads: Array<[string, string]> = [
    ['accountDeletionRequest', 'findUnique'],
    ['match', 'findMany'],
    ['datePlan', 'findMany'],
    ['dateStake', 'findMany'],
    ['stake', 'findMany'],
    ['stakeIntent', 'findMany'],
    ['paypalSubscription', 'findMany'],
    ['user', 'findUnique'],
  ];
  for (const [model, method] of reads) {
    vi.spyOn((prisma as any)[model], method).mockImplementation((args: any) => tx[model][method](args));
  }
  vi.spyOn(prisma, '$queryRaw').mockResolvedValue([] as never);
  getStatus.mockImplementation(async (id: string) => {
    events.push(`paypal.lookup:${id}`);
    return 'ACTIVE';
  });
  cancel.mockImplementation(async (id: string) => {
    events.push(`paypal.cancel:${id}`);
  });
}

function stubDeletion(tx: any, events: string[] = []) {
  vi.spyOn(prisma.accountDeletionRequest, 'findMany').mockResolvedValue([
    { id: requestId, userId },
  ] as never);
  vi.spyOn(prisma.accountDeletionRequest, 'update').mockResolvedValue({} as never);
  vi.spyOn(prisma.accountDeletionRequest, 'updateMany').mockResolvedValue({ count: 1 } as never);
  vi.spyOn(prisma.retentionJobRun, 'create').mockResolvedValue({ id: 'synthetic-job' } as never);
  vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
    events.push('$transaction');
    return callback(tx);
  });
  routeBaseReadsTo(tx, events);
  vi.spyOn(retention, 'finishRetentionJobRun').mockResolvedValue(undefined);
  const purge = vi.spyOn(retention, 'purgeUserSensitiveArtifacts').mockResolvedValue({
    selfieKeysDeleted: 0,
    faceCheckKeysDeleted: 0,
    chemistryKeysDeleted: 0,
    profilePhotoKeysDeleted: 0,
  });
  vi.spyOn(emailPreferences, 'suppressEmailForDeletion').mockResolvedValue(undefined);
  return { purge };
}

const openDateStake = {
  status: 'authorized',
  ruleOutcome: null,
  paypalOrderId: 'ORDER1',
  paypalAuthorizationId: 'AUTH1',
  authorizedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
  createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
};

beforeEach(() => {
  getStatus.mockReset();
  cancel.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('account deletion processing with stakes', () => {
  it('postpones a member with an open stake: nothing deleted or purged, still pending, metadata kept', async () => {
    const order: Order = [];
    const tx = fakeTx(order, { match: [{ id: matchId }], dateStake: [openDateStake] });
    const { purge } = stubDeletion(tx);
    const before = Date.now();

    const summary = await runAccountDeletionProcessingJob();

    expect(summary.postponed).toBe(1);
    expect(summary.completed).toBe(0);
    expect(summary.blocked).toBe(0);
    expect(order).toEqual([]);
    expect(getStatus).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(prisma.paypalSubscription.findMany).not.toHaveBeenCalled();
    expect(purge).not.toHaveBeenCalled();
    expect(emailPreferences.suppressEmailForDeletion).not.toHaveBeenCalled();
    expect(tx.user.delete).not.toHaveBeenCalled();

    const updates = tx.accountDeletionRequest.update.mock.calls.map(([args]: any[]) => args);
    expect(updates).toHaveLength(1);
    const { data } = updates[0];
    expect(data.status).toBeUndefined();
    expect(data.blockedAt).toBeUndefined();
    const postponeMs = ACCOUNT_DELETION_POSTPONE_HOURS * 60 * 60 * 1000;
    expect(data.executableAt.getTime()).toBeGreaterThanOrEqual(before + postponeMs);
    expect(data.metadata).toMatchObject(existingMetadata);
    expect(data.metadata.postponed).toEqual({
      reason: 'open_stake',
      checkedAt: expect.any(String),
      nextCheckAt: data.executableAt.toISOString(),
      count: 1,
    });
    expect(retention.finishRetentionJobRun).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'SUCCEEDED',
        summary: expect.objectContaining({ postponed: 1 }),
      }),
    );
  });

  it('deletes settled stake rows before the matches and the user', async () => {
    const order: Order = [];
    const settled = { ...openDateStake, status: 'failed', ruleOutcome: 'authorization_voided' };
    const tx = fakeTx(order, { match: [{ id: matchId }], dateStake: [settled] });
    stubDeletion(tx);

    const summary = await runAccountDeletionProcessingJob();

    expect(summary.completed).toBe(1);
    expect(summary.postponed).toBe(0);
    const stakeIndex = order.indexOf('dateStake.deleteMany');
    expect(stakeIndex).toBeGreaterThanOrEqual(0);
    expect(stakeIndex).toBeLessThan(order.indexOf('match.deleteMany'));
    expect(order.indexOf('match.deleteMany')).toBeLessThan(order.indexOf('user.delete'));
    expect(order[order.length - 1]).toBe('user.delete');

    const completion = tx.accountDeletionRequest.update.mock.calls
      .map(([args]: any[]) => args.data)
      .find((data: any) => data.status === 'completed');
    expect(completion.metadata.deletedIdentityHash).toBe(existingMetadata.deletedIdentityHash);
    expect(completion.metadata.accountDeletion.matchDataPurge).toMatchObject({
      matches: 0,
      dateStakes: 0,
    });
  });

  it('keeps existing metadata on a blocked request, records a sanitized code, a job error and one log line', async () => {
    const order: Order = [];
    const tx = fakeTx(order);
    stubDeletion(tx);
    const failure = Object.assign(
      new Error('Foreign key violated for member-c1@example.test 00000000-0000'),
      {
        code: 'P2003',
      },
    );
    tx.user.delete.mockRejectedValueOnce(failure);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const summary = await runAccountDeletionProcessingJob();

    expect(summary.blocked).toBe(1);
    const blocked = vi.mocked(prisma.accountDeletionRequest.update).mock.calls[0][0] as any;
    expect(blocked.data.status).toBe('blocked');
    expect(blocked.data.metadata).toMatchObject(existingMetadata);
    expect(blocked.data.metadata.accountDeletion).toMatchObject({
      status: 'blocked',
      error: 'P2003',
      errorClass: 'Error',
    });
    expect(JSON.stringify(blocked.data.metadata)).not.toContain('example.test');

    expect(retention.finishRetentionJobRun).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'FAILED',
        error: 'blocked_requests:1',
        summary: expect.objectContaining({ blocked: 1 }),
      }),
    );
    const lines = log.mock.calls
      .map(([line]) => String(line))
      .filter((line) => line.includes('account_deletion.blocked'));
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toEqual({
      event: 'account_deletion.blocked',
      requestId,
      code: 'P2003',
    });
    expect(lines[0]).not.toContain('example.test');
    expect(lines[0]).not.toContain(userId);
  });
});

describe('account deletion processing with a PayPal subscription', () => {
  const subscriptionRows = { paypalSubscription: [{ subscriptionId: 'I-SYNTHC1', status: 'ACTIVE' }] };

  it('cancels the subscription before the transaction, then deletes and records the counts', async () => {
    const order: Order = [];
    const events: string[] = [];
    const tx = fakeTx(order, subscriptionRows);
    stubDeletion(tx, events);

    const summary = await runAccountDeletionProcessingJob();

    expect(summary.completed).toBe(1);
    expect(events).toEqual(['paypal.lookup:I-SYNTHC1', 'paypal.cancel:I-SYNTHC1', '$transaction']);
    expect(cancel).toHaveBeenCalledWith('I-SYNTHC1', "Account deleted at the member's request");
    expect(tx.user.delete).toHaveBeenCalledTimes(1);
    const completion = tx.accountDeletionRequest.update.mock.calls
      .map(([args]: any[]) => args.data)
      .find((data: any) => data.status === 'completed');
    expect(completion.metadata.accountDeletion.subscriptionCancel).toEqual({
      cancelled: 1,
      alreadyInactive: 0,
      notBillable: 0,
      failed: 0,
    });
  });

  it('keeps the account and postpones the request when the cancel fails', async () => {
    const order: Order = [];
    const events: string[] = [];
    const tx = fakeTx(order, subscriptionRows);
    const { purge } = stubDeletion(tx, events);
    cancel.mockRejectedValue(new PaypalApiError(503));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const before = Date.now();

    const summary = await runAccountDeletionProcessingJob();

    expect(summary).toMatchObject({ postponed: 1, completed: 0, blocked: 0 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(order).toEqual([]);
    expect(purge).not.toHaveBeenCalled();
    expect(tx.user.delete).not.toHaveBeenCalled();
    expect(prisma.accountDeletionRequest.update).not.toHaveBeenCalled();

    const updates = vi.mocked(prisma.accountDeletionRequest.updateMany).mock.calls.map(([args]) => args as any);
    expect(updates).toHaveLength(1);
    expect(updates[0].where).toEqual({ id: requestId, status: 'pending' });
    const { data } = updates[0];
    expect(data.status).toBeUndefined();
    const postponeMs = ACCOUNT_DELETION_POSTPONE_HOURS * 60 * 60 * 1000;
    expect(data.executableAt.getTime()).toBeGreaterThanOrEqual(before + postponeMs);
    expect(data.metadata).toMatchObject(existingMetadata);
    expect(data.metadata.postponed).toEqual({
      reason: 'subscription_cancel_failed',
      checkedAt: expect.any(String),
      nextCheckAt: data.executableAt.toISOString(),
      attempts: 1,
    });
    expect(retention.finishRetentionJobRun).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'SUCCEEDED' }),
    );
  });

  it('counts consecutive failures and does not continue an open-stake postponement count', async () => {
    const order: Order = [];
    const tx = fakeTx(order, subscriptionRows);
    stubDeletion(tx);
    cancel.mockRejectedValue(new PaypalApiError(503));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    tx.accountDeletionRequest.findUnique.mockResolvedValue({
      userId,
      status: 'pending',
      metadata: {
        ...existingMetadata,
        postponed: { reason: 'open_stake', checkedAt: 'x', nextCheckAt: 'y', count: 6, attempts: 6 },
      },
    });

    await runAccountDeletionProcessingJob();
    const first = vi.mocked(prisma.accountDeletionRequest.updateMany).mock.calls[0][0] as any;
    expect(first.data.metadata.postponed.attempts).toBe(1);

    tx.accountDeletionRequest.findUnique.mockResolvedValue({
      userId,
      status: 'pending',
      metadata: first.data.metadata,
    });
    await runAccountDeletionProcessingJob();
    const second = vi.mocked(prisma.accountDeletionRequest.updateMany).mock.calls[1][0] as any;
    expect(second.data.metadata.postponed.attempts).toBe(2);
  });

  it(`blocks the request on failure number ${7} and records the job as FAILED`, async () => {
    expect(SUBSCRIPTION_CANCEL_MAX_ATTEMPTS).toBe(7);
    const order: Order = [];
    const tx = fakeTx(order, subscriptionRows);
    stubDeletion(tx);
    cancel.mockRejectedValue(new PaypalApiError(503));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    tx.accountDeletionRequest.findUnique.mockResolvedValue({
      userId,
      status: 'pending',
      metadata: {
        ...existingMetadata,
        postponed: { reason: 'subscription_cancel_failed', checkedAt: 'x', nextCheckAt: 'y', attempts: 6 },
      },
    });

    const summary = await runAccountDeletionProcessingJob();

    expect(summary).toMatchObject({ blocked: 1, postponed: 0 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.accountDeletionRequest.updateMany).not.toHaveBeenCalled();
    const blocked = vi.mocked(prisma.accountDeletionRequest.update).mock.calls[0][0] as any;
    expect(blocked.where).toEqual({ id: requestId });
    expect(blocked.data.status).toBe('blocked');
    expect(blocked.data.metadata).toMatchObject(existingMetadata);
    expect(blocked.data.metadata.accountDeletion).toMatchObject({
      status: 'blocked',
      error: 'subscription_cancel_failed',
    });
    expect(retention.finishRetentionJobRun).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'FAILED', error: 'blocked_requests:1' }),
    );
    const blockedLines = log.mock.calls
      .map(([line]) => String(line))
      .filter((line) => line.includes('account_deletion.blocked'));
    expect(JSON.parse(blockedLines[0])).toEqual({
      event: 'account_deletion.blocked',
      requestId,
      code: 'subscription_cancel_failed',
    });
  });

  it('does not delete when the stake that skipped the subscription step settles before the transaction', async () => {
    const order: Order = [];
    const tx = fakeTx(order, { match: [{ id: matchId }], ...subscriptionRows });
    const { purge } = stubDeletion(tx);
    // Open for the two pre-transaction reads, settled inside the transaction.
    tx.dateStake.findMany
      .mockResolvedValueOnce([{ id: 'stake-1' }])
      .mockResolvedValueOnce([openDateStake])
      .mockResolvedValue([]);

    const summary = await runAccountDeletionProcessingJob();

    expect(summary).toMatchObject({ skipped: 1, completed: 0, postponed: 0 });
    expect(getStatus).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(purge).not.toHaveBeenCalled();
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it('does not delete when a subscription appears between the pre-check and the transaction', async () => {
    const order: Order = [];
    const tx = fakeTx(order);
    const { purge } = stubDeletion(tx);
    tx.paypalSubscription.findMany
      .mockResolvedValueOnce([{ subscriptionId: 'I-SYNTHA', status: 'ACTIVE' }])
      .mockResolvedValue([
        { subscriptionId: 'I-SYNTHA', status: 'CANCELLED' },
        { subscriptionId: 'I-SYNTHB', status: 'ACTIVE' },
      ]);

    const summary = await runAccountDeletionProcessingJob();

    expect(summary).toMatchObject({ skipped: 1, completed: 0, postponed: 0, blocked: 0 });
    expect(cancel.mock.calls.map(([id]) => id)).toEqual(['I-SYNTHA']);
    expect(tx.paypalSubscription.findMany).toHaveBeenCalledTimes(2);
    expect(purge).not.toHaveBeenCalled();
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it('deletes when the transaction sees only the subscriptions the pre-check settled', async () => {
    const order: Order = [];
    const tx = fakeTx(order, { paypalSubscription: [{ subscriptionId: 'I-SYNTHA', status: 'ACTIVE' }] });
    stubDeletion(tx);

    const summary = await runAccountDeletionProcessingJob();

    expect(summary.completed).toBe(1);
    expect(tx.paypalSubscription.findMany).toHaveBeenCalledTimes(2);
  });
});

describe('account deletion processing without external calls', () => {
  const activeRows = { paypalSubscription: [{ subscriptionId: 'I-SYNTHOFF', status: 'ACTIVE' }] };

  it('leaves a request whose member has a subscription to check completely untouched', async () => {
    const order: Order = [];
    const events: string[] = [];
    const tx = fakeTx(order, activeRows);
    const { purge } = stubDeletion(tx, events);

    const summary = await processDueAccountDeletionRequestsDetailed(20, { allowExternalCalls: false });

    expect(summary).toMatchObject({ skipped: 1, completed: 0, postponed: 0, blocked: 0 });
    expect(events).toEqual([]);
    expect(getStatus).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(prisma.accountDeletionRequest.update).not.toHaveBeenCalled();
    expect(prisma.accountDeletionRequest.updateMany).not.toHaveBeenCalled();
    expect(tx.accountDeletionRequest.update).not.toHaveBeenCalled();
    expect(purge).not.toHaveBeenCalled();
    expect(tx.user.delete).not.toHaveBeenCalled();
  });

  it.each([
    ['no subscription', {}],
    ['only a CANCELLED subscription', { paypalSubscription: [{ subscriptionId: 'I-SYNTHDONE', status: 'CANCELLED' }] }],
  ])('completes the deletion as before with %s', async (_label, rows) => {
    const order: Order = [];
    const tx = fakeTx(order, rows);
    stubDeletion(tx);

    expect(await processDueAccountDeletionRequests(20, { allowExternalCalls: false })).toBe(1);
    expect(tx.user.delete).toHaveBeenCalledTimes(1);
    expect(getStatus).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it.each([
    ['fetchAccountDeletionState', () => fetchAccountDeletionState(userId)],
    ['requestAccountDeletion', () => requestAccountDeletion(userId)],
    ['cancelAccountDeletionRequest', () => cancelAccountDeletionRequest(userId)],
  ])('%s processes due requests without calling PayPal', async (_name, invoke) => {
    const order: Order = [];
    const tx = fakeTx(order, activeRows);
    stubDeletion(tx);
    vi.spyOn(prisma.accountDeletionRequest, 'findFirst').mockResolvedValue(null as never);

    // What the caller does after processing does not matter here; only the processing step.
    await invoke().catch(() => undefined);

    expect(prisma.paypalSubscription.findMany).toHaveBeenCalled();
    expect(getStatus).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(tx.user.delete).not.toHaveBeenCalled();
  });
});

describe('account deletion state', () => {
  function stubState(request: Record<string, unknown>) {
    vi.spyOn(prisma.accountDeletionRequest, 'findMany').mockResolvedValue([] as never);
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({
      planStatus: 'inactive',
      membershipActiveUntil: null,
    } as never);
    vi.spyOn(prisma.accountDeletionRequest, 'findFirst').mockResolvedValue({
      id: requestId,
      force: false,
      requestedAt: new Date('2026-11-01T00:00:00.000Z'),
      executableAt: new Date(Date.now() + 60 * 60 * 1000),
      startedAt: null,
      completedAt: null,
      cancelledAt: null,
      blockedAt: null,
      ...request,
    } as never);
  }

  it('exposes postponement for a pending request postponed by an open stake', async () => {
    const nextCheckAt = '2026-11-18T12:00:00.000Z';
    stubState({
      status: 'pending',
      metadata: {
        ...existingMetadata,
        postponed: { reason: 'open_stake', checkedAt: 'x', nextCheckAt, count: 2 },
      },
    });

    const state = await fetchAccountDeletionState(userId);

    expect(state.postponement).toEqual({ reason: 'open_stake', nextCheckAt });
    expect(state.holdActive).toBe(false);
    expect(state.holdReason).toBeNull();
  });

  it.each(['completed', 'cancelled'])(
    'clears postponement once the request is %s',
    async (status) => {
      stubState({
        status,
        metadata: {
          postponed: { reason: 'open_stake', checkedAt: 'x', nextCheckAt: 'y', count: 1 },
        },
      });
      expect((await fetchAccountDeletionState(userId)).postponement).toBeNull();
    },
  );

  it('reports no postponement for a pending request without postponed metadata', async () => {
    stubState({ status: 'pending', metadata: existingMetadata });
    expect((await fetchAccountDeletionState(userId)).postponement).toBeNull();
  });

  it('exposes postponement for a request waiting on a failed subscription cancel', async () => {
    const nextCheckAt = '2026-11-18T12:00:00.000Z';
    stubState({
      status: 'pending',
      metadata: {
        ...existingMetadata,
        postponed: { reason: 'subscription_cancel_failed', checkedAt: 'x', nextCheckAt, attempts: 2 },
      },
    });

    expect((await fetchAccountDeletionState(userId)).postponement).toEqual({
      reason: 'subscription_cancel_failed',
      nextCheckAt,
    });
  });

  it.each([
    ['active_paid', 'I-SYNTH', 'paypal'],
    ['active_trial', 'I-SYNTH', 'paypal'],
    ['past_due', 'I-SYNTH', 'paypal'],
    ['canceled', 'I-SYNTH', null],
    ['inactive', 'I-SYNTH', null],
    ['active_paid', null, null],
  ])('subscriptionNotice for planStatus %s with subscription %s is %s', async (planStatus, subscriptionId, expected) => {
    stubState({ status: 'pending', metadata: existingMetadata });
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      planStatus,
      membershipActiveUntil: null,
      paypalSubscriptionId: subscriptionId,
    } as never);

    const state = await fetchAccountDeletionState(userId);

    expect(state.subscriptionNotice).toBe(expected);
    expect(JSON.stringify(state)).not.toContain('I-SYNTH');
  });
});
