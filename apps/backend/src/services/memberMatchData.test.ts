import { describe, expect, it, vi } from 'vitest';

import { loadMemberMatchScope, purgeMemberMatchData } from './memberMatchData';
import {
  STAKE_HOLD_VALIDITY_DAYS,
  classifyDateStakeHold,
  classifyLegacyStakeHold,
  classifyStakeIntentHold,
  countOpenMemberStakes,
} from './memberStakeHolds';

const userId = '00000000-0000-0000-0000-0000000000b1';
const partnerId = '00000000-0000-0000-0000-0000000000b2';
const matchId = '00000000-0000-0000-0000-0000000000b3';
const dateId = '00000000-0000-0000-0000-0000000000b4';
const now = new Date('2026-11-17T12:00:00.000Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

function recordingTx(
  order: string[],
  counts: Record<string, number> = {},
  rows: Record<string, unknown[]> = {},
) {
  const delegate = (name: string) => ({
    deleteMany: vi.fn(async () => {
      order.push(`${name}.deleteMany`);
      return { count: counts[name] ?? 0 };
    }),
    findMany: vi.fn(async () => rows[name] ?? []),
    update: vi.fn(async () => {
      order.push(`${name}.update`);
      return {};
    }),
  });
  return Object.fromEntries(
    [
      'match',
      'datePlan',
      'datePlanResponse',
      'datePlanDayOfSignal',
      'datePlanOutcomeResolution',
      'datePlanNextStepDecision',
      'feedback',
      'stake',
      'stakeIntent',
      'botNegotiation',
      'matchMessage',
      'dateStake',
      'conciergeAction',
      'rcfaAssessmentResponse',
      'rcfaAssessmentResult',
      'rcfaAssessmentSession',
      'report',
      'matchSlate',
    ].map((name) => [name, delegate(name)]),
  ) as Record<string, ReturnType<typeof delegate>>;
}

describe('loadMemberMatchScope', () => {
  it('collects the member matches on either side and their dates', async () => {
    const tx = recordingTx([], {}, { match: [{ id: matchId }], datePlan: [{ id: dateId }] });
    expect(await loadMemberMatchScope(tx as never, userId)).toEqual({
      matchIds: [matchId],
      dateIds: [dateId],
    });
    expect(tx.match.findMany).toHaveBeenCalledWith({
      where: { OR: [{ a: userId }, { b: userId }] },
      select: { id: true },
    });
    expect(tx.datePlan.findMany).toHaveBeenCalledWith({
      where: { matchId: { in: [matchId] } },
      select: { id: true },
    });
  });

  it('does not query dates when the member has no matches', async () => {
    const tx = recordingTx([]);
    expect(await loadMemberMatchScope(tx as never, userId)).toEqual({ matchIds: [], dateIds: [] });
    expect(tx.datePlan.findMany).not.toHaveBeenCalled();
  });
});

describe('purgeMemberMatchData', () => {
  it('deletes match data in dependency order and returns per-table counts', async () => {
    const order: string[] = [];
    const tx = recordingTx(order, {
      datePlanResponse: 2,
      datePlanDayOfSignal: 1,
      datePlanOutcomeResolution: 1,
      datePlanNextStepDecision: 1,
      feedback: 3,
      stake: 1,
      datePlan: 1,
      botNegotiation: 1,
      matchMessage: 4,
      dateStake: 1,
      conciergeAction: 2,
      match: 1,
      rcfaAssessmentResponse: 44,
      rcfaAssessmentResult: 1,
      rcfaAssessmentSession: 1,
    });

    const summary = await purgeMemberMatchData(tx as never, userId, {
      matchIds: [matchId],
      dateIds: [dateId],
    });

    expect(order).toEqual([
      'datePlanResponse.deleteMany',
      'datePlanDayOfSignal.deleteMany',
      'datePlanOutcomeResolution.deleteMany',
      'datePlanNextStepDecision.deleteMany',
      'feedback.deleteMany',
      'stake.deleteMany',
      'datePlan.deleteMany',
      'botNegotiation.deleteMany',
      'matchMessage.deleteMany',
      'dateStake.deleteMany',
      'conciergeAction.deleteMany',
      'match.deleteMany',
      'rcfaAssessmentResponse.deleteMany',
      'rcfaAssessmentResult.deleteMany',
      'rcfaAssessmentSession.deleteMany',
    ]);
    expect(tx.matchMessage.deleteMany).toHaveBeenCalledWith({
      where: { OR: [{ matchId: { in: [matchId] } }, { senderId: userId }] },
    });
    expect(tx.feedback.deleteMany).toHaveBeenCalledWith({
      where: { OR: [{ dateId: { in: [dateId] } }, { fromUser: userId }] },
    });
    expect(tx.dateStake.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [{ matchId: { in: [matchId] } }, { initiatorId: userId }, { counterpartId: userId }],
      },
    });
    expect(tx.conciergeAction.deleteMany).toHaveBeenCalledWith({
      where: { targetType: 'match', targetId: { in: [matchId] } },
    });
    expect(tx.rcfaAssessmentResponse.deleteMany).toHaveBeenCalledWith({
      where: { session: { userId } },
    });
    expect(summary).toEqual({
      datePlanResponses: 2,
      datePlanDayOfSignals: 1,
      datePlanOutcomeResolutions: 1,
      datePlanNextSteps: 1,
      feedback: 3,
      stakes: 1,
      dates: 1,
      botNegotiations: 1,
      matchMessages: 4,
      dateStakes: 1,
      matchConciergeActions: 2,
      matches: 1,
      rcfaResponses: 44,
      rcfaResults: 1,
      rcfaSessions: 1,
      reportsDeidentified: 0,
      slatesUpdated: 0,
    });
  });

  it('still deletes the member-keyed rows when the member has no matches', async () => {
    const order: string[] = [];
    const tx = recordingTx(order);
    await purgeMemberMatchData(tx as never, userId, { matchIds: [], dateIds: [] });
    expect(order).toEqual([
      'feedback.deleteMany',
      'stake.deleteMany',
      'matchMessage.deleteMany',
      'dateStake.deleteMany',
      'rcfaAssessmentResponse.deleteMany',
      'rcfaAssessmentResult.deleteMany',
      'rcfaAssessmentSession.deleteMany',
    ]);
    expect(tx.feedback.deleteMany).toHaveBeenCalledWith({ where: { OR: [{ fromUser: userId }] } });
  });

  it('keeps reports, nulls the member as reporter/reported and drops only a targetId equal to the member', async () => {
    const order: string[] = [];
    const tx = recordingTx(
      order,
      {},
      {
        report: [
          {
            id: 'r-filed',
            reporter: userId,
            reported: partnerId,
            metadata: { targetType: 'profile', targetId: partnerId },
          },
          {
            id: 'r-about',
            reporter: partnerId,
            reported: userId,
            metadata: { targetType: 'profile', targetId: userId, details: 'free text kept' },
          },
          {
            id: 'r-msg',
            reporter: partnerId,
            reported: userId,
            metadata: { targetType: 'message', targetId: 'm1', matchId },
          },
        ],
      },
    );

    const summary = await purgeMemberMatchData(tx as never, userId, { matchIds: [], dateIds: [] });

    expect(tx.report.findMany).toHaveBeenCalledWith({
      where: { OR: [{ reporter: userId }, { reported: userId }] },
      select: { id: true, reporter: true, reported: true, metadata: true },
    });
    expect(tx.report.deleteMany).not.toHaveBeenCalled();
    expect(tx.report.update.mock.calls.map(([args]: any[]) => args)).toEqual([
      { where: { id: 'r-filed' }, data: { reporter: null } },
      {
        where: { id: 'r-about' },
        data: { reported: null, metadata: { targetType: 'profile', details: 'free text kept' } },
      },
      { where: { id: 'r-msg' }, data: { reported: null } },
    ]);
    expect(summary.reportsDeidentified).toBe(3);
  });

  it("removes the member's entry from other members' cached slates and leaves other entries", async () => {
    const order: string[] = [];
    const tx = recordingTx(
      order,
      {},
      {
        matchSlate: [
          {
            id: 'slate-1',
            data: {
              ok: true,
              items: [
                { id: userId, safeProfileSummary: { displayName: 'Synthetic' } },
                { id: 'other' },
              ],
            },
          },
        ],
      },
    );

    const summary = await purgeMemberMatchData(tx as never, userId, { matchIds: [], dateIds: [] });

    expect(tx.matchSlate.findMany).toHaveBeenCalledWith({
      where: {
        userId: { not: userId },
        data: { path: ['items'], array_contains: [{ id: userId }] },
      },
      select: { id: true, data: true },
    });
    expect(tx.matchSlate.update).toHaveBeenCalledWith({
      where: { id: 'slate-1' },
      data: { data: { ok: true, items: [{ id: 'other' }] } },
    });
    expect(summary.slatesUpdated).toBe(1);
  });

  it('propagates delete failures so the deletion transaction aborts', async () => {
    const tx = recordingTx([]);
    tx.match.deleteMany.mockRejectedValueOnce(new Error('synthetic restrict violation'));
    await expect(
      purgeMemberMatchData(tx as never, userId, { matchIds: [matchId], dateIds: [] }),
    ).rejects.toThrow('synthetic restrict violation');
  });
});

describe('stake hold classification', () => {
  const dateStake = (overrides: Record<string, unknown>) => ({
    status: 'pending',
    ruleOutcome: null,
    paypalOrderId: null,
    paypalAuthorizationId: null,
    authorizedAt: null,
    createdAt: daysAgo(1),
    ...overrides,
  });

  it.each([
    ['pending, never sent to PayPal', {}, 'settled'],
    [
      'failed (cancelled) without provider ids',
      { status: 'failed', ruleOutcome: 'cancelled' },
      'settled',
    ],
    [
      'released_both without provider ids',
      { status: 'released_both', ruleOutcome: 'both_show' },
      'settled',
    ],
    ['released_one without provider ids', { status: 'released_one' }, 'settled'],
    ['pending with a PayPal order', { paypalOrderId: 'ORDER1' }, 'open'],
    [
      'pending with cleanup required',
      { paypalOrderId: 'ORDER1', ruleOutcome: 'authorization_cleanup_required' },
      'open',
    ],
    [
      'authorized',
      {
        status: 'authorized',
        paypalOrderId: 'ORDER1',
        paypalAuthorizationId: 'AUTH1',
        authorizedAt: daysAgo(2),
      },
      'open',
    ],
    ['authorized without provider ids (inconsistent)', { status: 'authorized' }, 'open'],
    [
      'failed and voided',
      {
        status: 'failed',
        ruleOutcome: 'authorization_voided',
        paypalOrderId: 'ORDER1',
        paypalAuthorizationId: 'AUTH1',
        authorizedAt: daysAgo(2),
      },
      'settled',
    ],
    [
      'failed (cancelled) with an order, void not recorded',
      {
        status: 'failed',
        ruleOutcome: 'cancelled',
        paypalOrderId: 'ORDER1',
        paypalAuthorizationId: 'AUTH1',
        authorizedAt: daysAgo(2),
      },
      'open',
    ],
    [
      'released_one retains the hold',
      {
        status: 'released_one',
        paypalOrderId: 'ORDER1',
        paypalAuthorizationId: 'AUTH1',
        authorizedAt: daysAgo(2),
      },
      'open',
    ],
    [
      'released_both one_show retains the hold',
      {
        status: 'released_both',
        ruleOutcome: 'one_show',
        paypalOrderId: 'ORDER1',
        paypalAuthorizationId: 'AUTH1',
        authorizedAt: daysAgo(2),
      },
      'open',
    ],
    [
      'released_both both_show, release not recorded',
      {
        status: 'released_both',
        ruleOutcome: 'both_show',
        paypalOrderId: 'ORDER1',
        paypalAuthorizationId: 'AUTH1',
        authorizedAt: daysAgo(2),
      },
      'open',
    ],
    ['unknown status', { status: 'mystery' }, 'open'],
    [
      'authorization older than the validity window',
      {
        status: 'released_one',
        paypalOrderId: 'ORDER1',
        paypalAuthorizationId: 'AUTH1',
        authorizedAt: daysAgo(STAKE_HOLD_VALIDITY_DAYS),
      },
      'settled',
    ],
    [
      'authorization just inside the validity window',
      {
        status: 'authorized',
        paypalOrderId: 'ORDER1',
        paypalAuthorizationId: 'AUTH1',
        authorizedAt: daysAgo(STAKE_HOLD_VALIDITY_DAYS - 1),
        createdAt: daysAgo(90),
      },
      'open',
    ],
    [
      'never authorized, created beyond the window',
      {
        status: 'mystery',
        paypalOrderId: 'ORDER1',
        createdAt: daysAgo(STAKE_HOLD_VALIDITY_DAYS + 1),
      },
      'settled',
    ],
  ])('date stake: %s -> %s', (_label, overrides, expected) => {
    expect(classifyDateStakeHold(dateStake(overrides) as never, now)).toBe(expected);
  });

  const intent = (overrides: Record<string, unknown>) => ({
    status: 'pending_approval',
    stripePaymentIntentId: null,
    paypalOrderId: null,
    paypalAuthorizationId: null,
    authExpiresAt: null,
    createdAt: daysAgo(1),
    ...overrides,
  });

  it.each([
    ['captured', { status: 'captured', paypalOrderId: 'O' }, 'settled'],
    ['voided', { status: 'voided', paypalAuthorizationId: 'A' }, 'settled'],
    ['expired', { status: 'expired', paypalAuthorizationId: 'A' }, 'settled'],
    ['pending approval without provider ids', {}, 'settled'],
    ['pending approval with a PayPal order', { paypalOrderId: 'O' }, 'open'],
    ['pending approval with a Stripe intent', { stripePaymentIntentId: 'pi_1' }, 'open'],
    [
      'authorized, hold not yet expired',
      {
        status: 'authorized',
        paypalAuthorizationId: 'A',
        authExpiresAt: new Date(now.getTime() + 60_000),
      },
      'open',
    ],
    [
      'authorized, authExpiresAt passed',
      {
        status: 'authorized',
        paypalAuthorizationId: 'A',
        authExpiresAt: new Date(now.getTime() - 60_000),
      },
      'settled',
    ],
    [
      'authorized without authExpiresAt, inside window',
      { status: 'authorized', stripePaymentIntentId: 'pi_1' },
      'open',
    ],
    [
      'authorized without authExpiresAt, beyond window',
      {
        status: 'authorized',
        stripePaymentIntentId: 'pi_1',
        createdAt: daysAgo(STAKE_HOLD_VALIDITY_DAYS),
      },
      'settled',
    ],
    ['unknown status without provider ids', { status: 'mystery' }, 'open'],
  ])('stake intent: %s -> %s', (_label, overrides, expected) => {
    expect(classifyStakeIntentHold(intent(overrides) as never, now)).toBe(expected);
  });

  it.each([
    ['no Stripe reference', { stripePi: null, createdAt: daysAgo(1) }, 'settled'],
    ['Stripe reference inside the window', { stripePi: 'pi_1', createdAt: daysAgo(1) }, 'open'],
    [
      'Stripe reference beyond the window',
      { stripePi: 'pi_1', createdAt: daysAgo(STAKE_HOLD_VALIDITY_DAYS) },
      'settled',
    ],
  ])('legacy stake: %s -> %s', (_label, row, expected) => {
    expect(classifyLegacyStakeHold(row as never, now)).toBe(expected);
  });
});

describe('countOpenMemberStakes', () => {
  it('looks at every stake tied to the member or the member matches and dates', async () => {
    const tx = recordingTx(
      [],
      {},
      {
        dateStake: [
          {
            id: 'ds-open',
            status: 'authorized',
            ruleOutcome: null,
            paypalOrderId: 'O',
            paypalAuthorizationId: 'A',
            authorizedAt: daysAgo(1),
            createdAt: daysAgo(1),
          },
          {
            id: 'ds-settled',
            status: 'pending',
            ruleOutcome: null,
            paypalOrderId: null,
            paypalAuthorizationId: null,
            authorizedAt: null,
            createdAt: daysAgo(1),
          },
        ],
        stake: [{ stripePi: 'pi_1', createdAt: daysAgo(1) }],
        stakeIntent: [
          {
            status: 'voided',
            stripePaymentIntentId: null,
            paypalOrderId: 'O',
            paypalAuthorizationId: 'A',
            authExpiresAt: null,
            createdAt: daysAgo(1),
          },
        ],
      },
    );
    (tx as any).$queryRaw = vi.fn(async () => []);

    expect(
      await countOpenMemberStakes(
        tx as never,
        userId,
        { matchIds: [matchId], dateIds: [dateId] },
        now,
      ),
    ).toBe(2);
    expect(tx.dateStake.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          OR: [{ initiatorId: userId }, { counterpartId: userId }, { matchId: { in: [matchId] } }],
        },
      }),
    );
    expect(tx.stake.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { OR: [{ userId }, { dateId: { in: [dateId] } }] } }),
    );
    expect(tx.stakeIntent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { OR: [{ userId }, { dateId: { in: [dateId] } }] } }),
    );
  });

  it('locks each in-scope date stake row before reading the rows it classifies', async () => {
    const calls: string[] = [];
    const scopeWhere = {
      OR: [{ initiatorId: userId }, { counterpartId: userId }, { matchId: { in: [matchId] } }],
    };
    const neverSent = {
      id: 'ds-1',
      status: 'pending',
      ruleOutcome: null,
      paypalOrderId: null,
      paypalAuthorizationId: null,
      authorizedAt: null,
      createdAt: daysAgo(1),
    };
    const dateStakeFindMany = vi
      .fn()
      // First lookup: ids only; the row has not been sent to PayPal yet.
      .mockImplementationOnce(async (args: any) => {
        calls.push(`dateStake.findMany:${Object.keys(args.select).join(',')}`);
        return [{ id: 'ds-1' }, { id: 'ds-2' }];
      })
      // Post-lock read: a concurrent flow stored an order id before our lock.
      .mockImplementationOnce(async (args: any) => {
        calls.push(`dateStake.findMany:${Object.keys(args.select).join(',')}`);
        return [
          { ...neverSent, paypalOrderId: 'ORDER1' },
          { ...neverSent, id: 'ds-2' },
        ];
      });
    const tx = {
      $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        calls.push(`lock:${strings.join('?')}:${values.join(',')}`);
        return [];
      }),
      dateStake: { findMany: dateStakeFindMany },
      stake: { findMany: vi.fn(async () => []) },
      stakeIntent: { findMany: vi.fn(async () => []) },
    };

    expect(
      await countOpenMemberStakes(tx as never, userId, { matchIds: [matchId], dateIds: [] }, now),
    ).toBe(1);

    const lock = 'SELECT id FROM date_stakes WHERE id = ?::uuid FOR UPDATE';
    expect(calls).toEqual([
      'dateStake.findMany:id',
      `lock:${lock}:ds-1`,
      `lock:${lock}:ds-2`,
      'dateStake.findMany:status,ruleOutcome,paypalOrderId,paypalAuthorizationId,authorizedAt,createdAt',
    ]);
    expect(dateStakeFindMany.mock.calls.map(([args]: any[]) => args.where)).toEqual([
      scopeWhere,
      scopeWhere,
    ]);
  });

  it('does not lock or re-read when no date stake is in scope', async () => {
    const tx = {
      $queryRaw: vi.fn(async () => []),
      dateStake: { findMany: vi.fn(async () => []) },
      stake: { findMany: vi.fn(async () => []) },
      stakeIntent: { findMany: vi.fn(async () => []) },
    };
    expect(
      await countOpenMemberStakes(tx as never, userId, { matchIds: [], dateIds: [] }, now),
    ).toBe(0);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.dateStake.findMany).toHaveBeenCalledTimes(1);
  });
});
