import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./paypalClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./paypalClient')>()),
  getPaypalSubscriptionStatus: vi.fn(),
  cancelPaypalSubscription: vi.fn(),
}));

import { prisma } from '../db/prisma';
import { deleteAccountAsAdmin, fetchAccountDeletionState, runAccountDeletionProcessingJob } from './accountDeletionService';
import { hashDeletedIdentity } from './deletedIdentity';
import * as emailPreferences from './emailPreferences';
import { PaypalApiError, cancelPaypalSubscription, getPaypalSubscriptionStatus } from './paypalClient';
import * as retention from './retentionOps';

const getStatus = vi.mocked(getPaypalSubscriptionStatus);
const cancel = vi.mocked(cancelPaypalSubscription);

const userId = '00000000-0000-0000-0000-0000000000d1';
const matchId = '00000000-0000-0000-0000-0000000000d3';
const memberRequestId = 'synthetic-member-request-d1';
const adminRequestId = 'synthetic-admin-request-d1';
const email = 'Member-d1@Example.test';

type Order = string[];

// Same recording fake as accountDeletionProcessing.test.ts: delegate methods resolve to empty
// results unless `rows` supplies findMany rows; destructive calls are appended to `order`.
function fakeTx(order: Order, rows: Record<string, unknown[]> = {}) {
  const delegates = new Map<string, Record<string, any>>();
  const delegateFor = (name: string) => {
    if (!delegates.has(name)) {
      const methods: Record<string, any> = {};
      for (const method of ['findMany', 'findUnique', 'deleteMany', 'delete', 'update', 'updateMany']) {
        methods[method] = vi.fn(async (args: any) => {
          if (method === 'findMany') return rows[name] ?? [];
          if (method === 'findUnique') return null;
          if (method !== 'update' || name !== 'accountDeletionRequest') order.push(`${name}.${method}`);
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
  tx.user.findUnique.mockResolvedValue({ email });
  return tx;
}

/** Stubs the base client; the request the admin path creates is what the fake then reads back. */
function stub(tx: any, events: string[] = []) {
  let stored: { status: string; metadata: unknown } | null = null;
  const create = vi.spyOn(prisma.accountDeletionRequest, 'create').mockImplementation((async (args: any) => {
    stored = { status: args.data.status, metadata: args.data.metadata };
    tx.accountDeletionRequest.findUnique.mockImplementation(async () => (stored ? { userId, ...stored } : null));
    return { id: adminRequestId };
  }) as never);
  const findMany = vi.spyOn(prisma.accountDeletionRequest, 'findMany').mockResolvedValue([] as never);
  vi.spyOn(prisma.accountDeletionRequest, 'update').mockResolvedValue({} as never);
  vi.spyOn(prisma.accountDeletionRequest, 'updateMany').mockResolvedValue({ count: 1 } as never);
  vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => {
    events.push('$transaction');
    return callback(tx);
  });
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
  const purge = vi.spyOn(retention, 'purgeUserSensitiveArtifacts').mockResolvedValue({
    selfieKeysDeleted: 0,
    faceCheckKeysDeleted: 0,
    chemistryKeysDeleted: 0,
    profilePhotoKeysDeleted: 0,
  });
  vi.spyOn(emailPreferences, 'suppressEmailForDeletion').mockResolvedValue(undefined);
  return { create, findMany, purge };
}

/** Every write to an account deletion request, from the base client and the transaction. */
function requestWrites(tx: any) {
  return [
    ...vi.mocked(prisma.accountDeletionRequest.update).mock.calls,
    ...vi.mocked(prisma.accountDeletionRequest.updateMany).mock.calls,
    ...tx.accountDeletionRequest.update.mock.calls,
    ...tx.accountDeletionRequest.updateMany.mock.calls,
  ].map(([args]: any[]) => args);
}

function cancellation() {
  return vi
    .mocked(prisma.accountDeletionRequest.updateMany)
    .mock.calls.map(([args]) => args as any)
    .find((args) => args.data.status === 'cancelled');
}

const openDateStake = {
  status: 'authorized',
  ruleOutcome: null,
  paypalOrderId: 'ORDER1',
  paypalAuthorizationId: 'AUTH1',
  authorizedAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
  createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
};
const subscriptionRows = { paypalSubscription: [{ subscriptionId: 'I-SYNTHD1', status: 'ACTIVE' }] };

beforeEach(() => {
  getStatus.mockReset();
  cancel.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('deleteAccountAsAdmin', () => {
  it('creates its own forced request, deletes through the member path and completes the tombstone', async () => {
    const order: Order = [];
    const events: string[] = [];
    const tx = fakeTx(order, { match: [{ id: matchId }], ...subscriptionRows });
    const { create, findMany } = stub(tx, events);

    await expect(deleteAccountAsAdmin(userId)).resolves.toEqual({ status: 'deleted' });

    const created = (create.mock.calls[0][0] as any).data;
    expect(created).toMatchObject({
      userId,
      status: 'pending',
      reason: 'admin_delete',
      force: true,
      metadata: { deletedIdentityHash: hashDeletedIdentity(email), source: 'admin_delete' },
    });
    expect(created.executableAt.getTime()).toBe(created.requestedAt.getTime());
    expect(findMany).not.toHaveBeenCalled();
    // The subscription is cancelled at PayPal before anything is deleted.
    expect(events).toEqual(['paypal.lookup:I-SYNTHD1', 'paypal.cancel:I-SYNTHD1', '$transaction']);
    expect(order[order.length - 1]).toBe('user.delete');
    expect(order).not.toContain('report.deleteMany');

    const completion = tx.accountDeletionRequest.update.mock.calls
      .map(([args]: any[]) => args)
      .find((args: any) => args.data.status === 'completed');
    expect(completion.where).toEqual({ id: adminRequestId });
    expect(completion.data.metadata).toMatchObject({
      deletedIdentityHash: hashDeletedIdentity(email),
      source: 'admin_delete',
      accountDeletion: { status: 'completed', subscriptionCancel: { cancelled: 1, failed: 0 } },
    });
    expect(cancellation()).toBeUndefined();
  });

  it('purges in the same order as the scheduled member deletion', async () => {
    const adminOrder: Order = [];
    stub(fakeTx(adminOrder, { match: [{ id: matchId }] }));
    await deleteAccountAsAdmin(userId);
    vi.restoreAllMocks();

    const memberOrder: Order = [];
    const memberTx = fakeTx(memberOrder, { match: [{ id: matchId }] });
    stub(memberTx);
    vi.mocked(prisma.accountDeletionRequest.findMany).mockResolvedValue([{ id: memberRequestId, userId }] as never);
    memberTx.accountDeletionRequest.findUnique.mockResolvedValue({
      userId,
      status: 'pending',
      metadata: { deletedIdentityHash: 'synthetic-hash-d1' },
    });
    vi.spyOn(prisma.retentionJobRun, 'create').mockResolvedValue({ id: 'synthetic-job' } as never);
    vi.spyOn(retention, 'finishRetentionJobRun').mockResolvedValue(undefined);
    expect((await runAccountDeletionProcessingJob()).completed).toBe(1);

    expect(adminOrder.length).toBeGreaterThan(5);
    expect(adminOrder).toEqual(memberOrder);
  });

  it('refuses with open_stake: nothing deleted, no PayPal call, the admin request ends cancelled', async () => {
    const order: Order = [];
    const tx = fakeTx(order, { match: [{ id: matchId }], dateStake: [openDateStake], ...subscriptionRows });
    const { purge } = stub(tx);

    await expect(deleteAccountAsAdmin(userId)).resolves.toEqual({ status: 'open_stake' });

    expect(order).toEqual([]);
    expect(purge).not.toHaveBeenCalled();
    expect(tx.user.delete).not.toHaveBeenCalled();
    expect(getStatus).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(emailPreferences.suppressEmailForDeletion).not.toHaveBeenCalled();
    const cancelled = cancellation();
    expect(cancelled.where).toMatchObject({ id: adminRequestId });
    expect(cancelled.data.cancelledAt).toBeInstanceOf(Date);
    expect(cancelled.data.metadata).toMatchObject({
      deletedIdentityHash: hashDeletedIdentity(email),
      source: 'admin_delete',
      adminRefusal: { error: 'open_stake' },
    });
  });

  it('refuses with subscription_cancel_failed when PayPal cannot cancel: nothing deleted, request cancelled', async () => {
    const order: Order = [];
    const tx = fakeTx(order, subscriptionRows);
    const { purge } = stub(tx);
    cancel.mockRejectedValue(new PaypalApiError(503));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(deleteAccountAsAdmin(userId)).resolves.toEqual({ status: 'subscription_cancel_failed' });

    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(order).toEqual([]);
    expect(purge).not.toHaveBeenCalled();
    expect(tx.user.delete).not.toHaveBeenCalled();
    expect(cancellation().data.metadata.adminRefusal).toMatchObject({ error: 'subscription_cancel_failed' });
  });

  it('refuses with failed and the sanitized code on a blocked outcome; the request is cancelled, never blocked', async () => {
    const order: Order = [];
    const tx = fakeTx(order);
    stub(tx);
    tx.user.delete.mockRejectedValueOnce(
      Object.assign(new Error('Foreign key violated for member-d1@example.test'), { code: 'P2003' }),
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(deleteAccountAsAdmin(userId)).resolves.toEqual({ status: 'failed', code: 'P2003' });

    const writes = requestWrites(tx);
    expect(writes.some((args) => args.data.status === 'blocked')).toBe(false);
    const cancelled = cancellation();
    expect(cancelled.data.metadata.adminRefusal).toMatchObject({ error: 'failed', code: 'P2003' });
    expect(JSON.stringify(cancelled.data.metadata)).not.toContain('example.test');
    expect(log.mock.calls.map(([line]) => String(line)).join('\n')).not.toContain('example.test');
  });

  it('answers not_found without creating a request', async () => {
    const tx = fakeTx([]);
    const { create } = stub(tx);
    tx.user.findUnique.mockResolvedValue(null);

    await expect(deleteAccountAsAdmin(userId)).resolves.toEqual({ status: 'not_found' });

    expect(create).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    ['deleted', {}],
    ['refused', { dateStake: [openDateStake] }],
  ])('leaves a pending request the member created untouched when %s', async (_label, rows) => {
    const tx = fakeTx([], { match: [{ id: matchId }], ...rows });
    const { findMany } = stub(tx);

    await deleteAccountAsAdmin(userId);

    expect(findMany).not.toHaveBeenCalled();
    const touched = requestWrites(tx).map((args) => args.where.id);
    expect(touched.length).toBeGreaterThan(0);
    expect(touched.every((id) => id === adminRequestId)).toBe(true);
  });
});

describe('member deletion state after a refused admin delete', () => {
  it('ignores cancelled admin requests when picking the latest request', async () => {
    vi.spyOn(prisma.accountDeletionRequest, 'findMany').mockResolvedValue([] as never);
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({ planStatus: 'inactive', membershipActiveUntil: null } as never);
    const findFirst = vi.spyOn(prisma.accountDeletionRequest, 'findFirst').mockResolvedValue(null as never);

    const state = await fetchAccountDeletionState(userId);

    expect(state.status).toBe('none');
    const where = (findFirst.mock.calls[0][0] as any).where;
    expect(where.userId).toBe(userId);
    // Null-safe: a member request has reason null or free text and must still be found.
    expect(where.OR).toEqual([
      { status: { not: 'cancelled' } },
      { reason: null },
      { reason: { not: 'admin_delete' } },
    ]);
  });
});
