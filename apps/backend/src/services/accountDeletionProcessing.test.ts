import { afterEach, describe, expect, it, vi } from 'vitest';

import { prisma } from '../db/prisma';
import {
  ACCOUNT_DELETION_POSTPONE_HOURS,
  fetchAccountDeletionState,
  runAccountDeletionProcessingJob,
} from './accountDeletionService';
import * as emailPreferences from './emailPreferences';
import * as retention from './retentionOps';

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

function stubDeletion(tx: unknown) {
  vi.spyOn(prisma.accountDeletionRequest, 'findMany').mockResolvedValue([
    { id: requestId, userId },
  ] as never);
  vi.spyOn(prisma.accountDeletionRequest, 'update').mockResolvedValue({} as never);
  vi.spyOn(prisma.retentionJobRun, 'create').mockResolvedValue({ id: 'synthetic-job' } as never);
  vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => callback(tx));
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
});
