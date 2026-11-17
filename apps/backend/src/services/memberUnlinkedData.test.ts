import { afterEach, describe, expect, it, vi } from 'vitest';

// No member here has a PayPal subscription; mocked so a regression cannot reach the network.
vi.mock('./paypalClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./paypalClient')>()),
  getPaypalSubscriptionStatus: vi.fn(async () => {
    throw new Error('unexpected_paypal_call');
  }),
  cancelPaypalSubscription: vi.fn(async () => {
    throw new Error('unexpected_paypal_call');
  }),
}));

import { prisma } from '../db/prisma';
import { processDueAccountDeletionRequests } from './accountDeletionService';
import * as emailPreferences from './emailPreferences';
import { purgeMemberUnlinkedData } from './memberUnlinkedData';
import * as retention from './retentionOps';

const userId = '00000000-0000-0000-0000-0000000000a1';

function fakeTx(counts: Partial<Record<string, number>> = {}) {
  const delegate = (name: string) => ({
    deleteMany: vi.fn().mockResolvedValue({ count: counts[name] ?? 0 }),
  });
  return {
    conciergeSnapshot: delegate('conciergeSnapshot'),
    matchFeedback: delegate('matchFeedback'),
    otpToken: delegate('otpToken'),
    rcfaCompatibilityCache: delegate('rcfaCompatibilityCache'),
    conciergeAction: delegate('conciergeAction'),
  };
}

describe('purgeMemberUnlinkedData', () => {
  it('deletes email-keyed rows case-insensitively and id-keyed rows on either side', async () => {
    const tx = fakeTx({
      conciergeSnapshot: 1,
      matchFeedback: 2,
      otpToken: 3,
      rcfaCompatibilityCache: 4,
      conciergeAction: 5,
    });

    const result = await purgeMemberUnlinkedData(tx as never, {
      userId,
      email: '  Synthetic_Member@Example.TEST ',
    });

    // `_` must be escaped: Prisma renders insensitive equals as an unescaped ILIKE.
    const emailWhere = { where: { email: { equals: 'synthetic\\_member@example.test', mode: 'insensitive' } } };
    expect(tx.conciergeSnapshot.deleteMany).toHaveBeenCalledWith(emailWhere);
    expect(tx.matchFeedback.deleteMany).toHaveBeenCalledWith(emailWhere);
    expect(tx.otpToken.deleteMany).toHaveBeenCalledWith(emailWhere);
    expect(tx.rcfaCompatibilityCache.deleteMany).toHaveBeenCalledWith({
      where: { OR: [{ userAId: userId }, { userBId: userId }] },
    });
    expect(tx.conciergeAction.deleteMany).toHaveBeenCalledWith({
      where: { targetType: 'member', targetId: userId },
    });
    expect(result).toEqual({
      conciergeSnapshots: 1,
      matchFeedback: 2,
      otpTokens: 3,
      rcfaCompatibilityCache: 4,
      memberConciergeActions: 5,
    });
  });

  it('skips email-keyed tables when the email is unknown but still purges id-keyed rows', async () => {
    const tx = fakeTx({ rcfaCompatibilityCache: 1 });

    const result = await purgeMemberUnlinkedData(tx as never, { userId, email: null });

    expect(tx.conciergeSnapshot.deleteMany).not.toHaveBeenCalled();
    expect(tx.matchFeedback.deleteMany).not.toHaveBeenCalled();
    expect(tx.otpToken.deleteMany).not.toHaveBeenCalled();
    expect(tx.rcfaCompatibilityCache.deleteMany).toHaveBeenCalledTimes(1);
    expect(tx.conciergeAction.deleteMany).toHaveBeenCalledTimes(1);
    expect(result.rcfaCompatibilityCache).toBe(1);
    expect(result.conciergeSnapshots).toBe(0);
  });

  it('propagates delete failures so the surrounding transaction aborts', async () => {
    const tx = fakeTx();
    tx.otpToken.deleteMany.mockRejectedValueOnce(new Error('synthetic delete failure'));

    await expect(
      purgeMemberUnlinkedData(tx as never, { userId, email: 'member@example.test' }),
    ).rejects.toThrow('synthetic delete failure');
  });
});

describe('self-serve deletion wiring', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Match-scope, stake-check and match-data delegates (memberMatchData / memberStakeHolds).
  function matchDataDelegates() {
    return Object.fromEntries(
      [
        'match', 'datePlan', 'datePlanResponse', 'datePlanDayOfSignal', 'datePlanOutcomeResolution',
        'datePlanNextStepDecision', 'feedback', 'stake', 'stakeIntent', 'botNegotiation', 'matchMessage',
        'dateStake', 'rcfaAssessmentResponse', 'rcfaAssessmentResult', 'rcfaAssessmentSession', 'report', 'matchSlate',
      ].map((name) => [
        name,
        { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn().mockResolvedValue({ count: 0 }), update: vi.fn() },
      ]),
    );
  }

  function deletionTx(order: string[], overrides: { conciergeSnapshotDelete?: () => Promise<unknown> } = {}) {
    const tx = {
      ...matchDataDelegates(),
      ...fakeTx({ conciergeSnapshot: 1, rcfaCompatibilityCache: 2 }),
      $queryRaw: vi.fn().mockResolvedValue([{ id: userId }]),
      accountDeletionRequest: {
        findUnique: vi.fn().mockResolvedValue({ userId, status: 'pending', metadata: { deletedIdentityHash: 'h' } }),
        update: vi.fn().mockResolvedValue({}),
      },
      profilePhotoUpload: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      paypalSubscription: { findMany: vi.fn().mockResolvedValue([]) },
      accountDataExportJob: { findMany: vi.fn().mockResolvedValue([]), update: vi.fn() },
      user: {
        findUnique: vi.fn().mockResolvedValue({ email: 'Member@Example.test' }),
        delete: vi.fn().mockImplementation(async () => {
          order.push('user.delete');
          return {};
        }),
      },
    };
    tx.conciergeSnapshot.deleteMany.mockImplementation(
      overrides.conciergeSnapshotDelete ??
        (async () => {
          order.push('conciergeSnapshot.deleteMany');
          return { count: 1 };
        }),
    );
    return tx;
  }

  function stubDeletionDependencies(tx: any) {
    vi.spyOn(prisma.accountDeletionRequest, 'findMany').mockResolvedValue([
      { id: 'synthetic-deletion', userId },
    ] as never);
    // The pre-transaction reads (request, stakes, subscriptions) use the base client.
    for (const [model, method] of [
      ['accountDeletionRequest', 'findUnique'],
      ['match', 'findMany'],
      ['dateStake', 'findMany'],
      ['stake', 'findMany'],
      ['stakeIntent', 'findMany'],
      ['paypalSubscription', 'findMany'],
      ['user', 'findUnique'],
    ] as const) {
      vi.spyOn((prisma as any)[model], method).mockImplementation((args: any) => tx[model][method](args));
    }
    vi.spyOn(prisma, '$queryRaw').mockResolvedValue([] as never);
    vi.spyOn(prisma.accountDeletionRequest, 'update').mockResolvedValue({} as never);
    vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => callback(tx));
    vi.spyOn(retention, 'purgeUserSensitiveArtifacts').mockResolvedValue({
      selfieKeysDeleted: 0,
      faceCheckKeysDeleted: 0,
      chemistryKeysDeleted: 0,
      profilePhotoKeysDeleted: 0,
    });
    vi.spyOn(emailPreferences, 'suppressEmailForDeletion').mockResolvedValue(undefined);
  }

  it('purges unlinked rows before deleting the user and records counts in completion metadata', async () => {
    const order: string[] = [];
    const tx = deletionTx(order);
    stubDeletionDependencies(tx);

    expect(await processDueAccountDeletionRequests()).toBe(1);

    expect(order).toEqual(['conciergeSnapshot.deleteMany', 'user.delete']);
    expect(tx.otpToken.deleteMany).toHaveBeenCalledWith({
      where: { email: { equals: 'member@example.test', mode: 'insensitive' } },
    });
    const completion = tx.accountDeletionRequest.update.mock.calls
      .map(([args]: any[]) => args.data)
      .find((data: any) => data.status === 'completed');
    expect(completion.metadata.accountDeletion.unlinkedDataPurge).toEqual({
      conciergeSnapshots: 1,
      matchFeedback: 0,
      otpTokens: 0,
      rcfaCompatibilityCache: 2,
      memberConciergeActions: 0,
    });
  });

  it('blocks the deletion and keeps the user when an unlinked purge fails', async () => {
    const order: string[] = [];
    const tx = deletionTx(order, {
      conciergeSnapshotDelete: async () => {
        throw new Error('synthetic purge failure');
      },
    });
    stubDeletionDependencies(tx);

    expect(await processDueAccountDeletionRequests()).toBe(0);

    // Blocked by the purge failure itself, not by an earlier step.
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.conciergeSnapshot.deleteMany).toHaveBeenCalledTimes(1);
    expect(tx.user.delete).not.toHaveBeenCalled();
    const blocked = vi.mocked(prisma.accountDeletionRequest.update).mock.calls[0][0] as any;
    expect(blocked.data.status).toBe('blocked');
    expect(blocked.data.metadata.accountDeletion.errorClass).toBe('Error');
    expect(blocked.data.metadata.accountDeletion).not.toHaveProperty('unlinkedDataPurge');
  });
});
