import { describe, expect, it } from 'vitest';

import {
  buildMatchFollowThroughSummary,
  buildMemberFollowThroughSummary,
  type FollowThroughMatchContext,
  type FollowThroughMemberContext,
  type FollowThroughPlan,
} from './followThroughSummary';

function createPlan(overrides: Partial<FollowThroughPlan> = {}): FollowThroughPlan {
  return {
    id: 'plan-1',
    status: 'confirmed',
    startsAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
    isPast: false,
    feedbackCount: 0,
    responseLoop: null,
    dayOfLoop: null,
    outcomeLoop: null,
    alignmentLoop: null,
    nextStepLoop: null,
    ...overrides,
  };
}

function createMatchContext(
  overrides: Partial<FollowThroughMatchContext> = {},
): FollowThroughMatchContext {
  return {
    matchId: 'match-1',
    label: 'Avery + Jordan',
    matchStatus: 'CHAT_OPEN',
    chatOpenedAt: null,
    introWindowClosed: false,
    lastActivityAt: new Date().toISOString(),
    messageCount: 0,
    participantCount: 2,
    pairReportCount: 0,
    openModerationCases: 0,
    warmIntroLoop: null,
    plan: null,
    dateStakeStatus: null,
    ...overrides,
  };
}

function createMemberContext(
  overrides: Partial<FollowThroughMemberContext> = {},
): FollowThroughMemberContext {
  return {
    memberId: 'member-a',
    displayName: 'Avery',
    activeConversationCount: 0,
    pendingPlanCount: 0,
    pendingReflectionCount: 0,
    cooledConversationCount: 0,
    openModerationCases: 0,
    relatedMatches: [],
    ...overrides,
  };
}

describe('followThroughSummary', () => {
  it('prioritizes opener help when the warm intro needs a first move', () => {
    const summary = buildMatchFollowThroughSummary(
      createMatchContext({
        warmIntroLoop: {
          status: 'intro_help_requested',
          label: 'Concierge help requested',
          summary: 'Jordan asked concierge for help opening this match.',
          surfacedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
          latestResponseAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
          conversationStartedAt: null,
          openerSentOrChatStarted: false,
        },
      }),
    );

    expect(summary.primaryStatus).toBe('needs_opener_help');
    expect(summary.queueBucket).toBe('needs_opener_help');
    expect(summary.attentionLevel).toBe('high');
    expect(summary.recommendedAction).toBe('opening_move_assist');
  });

  it('lets date-day attention outrank earlier plan recovery states', () => {
    const summary = buildMatchFollowThroughSummary(
      createMatchContext({
        messageCount: 4,
        dateStakeStatus: 'authorized',
        plan: createPlan({
          responseLoop: {
            status: 'needs_new_time',
            latestResponseAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
            helpRequestedMemberIds: [],
          } as any,
          dayOfLoop: {
            status: 'needs_day_of_help',
            latestSignalAt: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
          } as any,
        }),
      }),
    );

    expect(summary.primaryStatus).toBe('date_day_attention');
    expect(summary.queueBucket).toBe('date_day_attention');
    expect(summary.recommendedAction).toBe('date_day_support');
    expect(summary.trustFlags).toContain('Date Stakes is already authorized for this match.');
  });

  it('keeps safety follow-up separate from generic momentum work', () => {
    const summary = buildMatchFollowThroughSummary(
      createMatchContext({
        openModerationCases: 1,
        pairReportCount: 1,
        plan: createPlan({
          dayOfLoop: {
            status: 'needs_day_of_help',
            latestSignalAt: new Date(Date.now() - 20 * 60 * 1000).toISOString(),
          } as any,
        }),
      }),
    );

    expect(summary.primaryStatus).toBe('safety_follow_up');
    expect(summary.queueBucket).toBe('safety_follow_up');
    expect(summary.recommendedAction).toBe('safety_review');
    expect(summary.safetyFlags.length).toBeGreaterThan(0);
  });

  it('surfaces second-date guidance only when saved post-date truth supports it', () => {
    const summary = buildMatchFollowThroughSummary(
      createMatchContext({
        messageCount: 6,
        plan: createPlan({
          nextStepLoop: {
            status: 'ready_for_second_date_proposal',
            latestIntentAt: new Date(Date.now() - 45 * 60 * 1000).toISOString(),
          } as any,
        }),
      }),
    );

    expect(summary.primaryStatus).toBe('second_date_follow_up');
    expect(summary.queueBucket).toBe('second_date_follow_up');
    expect(summary.recommendedAction).toBe('second_date_guidance');
  });

  it('selects the highest-attention related match as the member follow-through focus', () => {
    const stalledMatch = buildMatchFollowThroughSummary(
      createMatchContext({
        matchId: 'match-1',
        label: 'Avery + Jordan',
        messageCount: 3,
        lastActivityAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
      }),
    );
    const urgentMatch = buildMatchFollowThroughSummary(
      createMatchContext({
        matchId: 'match-2',
        label: 'Avery + Taylor',
        plan: createPlan({
          dayOfLoop: {
            status: 'possible_no_show_help_available',
            latestSignalAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
          } as any,
        }),
      }),
    );

    const summary = buildMemberFollowThroughSummary(
      createMemberContext({
        activeConversationCount: 2,
        relatedMatches: [
          {
            matchId: 'match-1',
            partnerName: 'Jordan',
            lastActivityAt: stalledMatch.lastMeaningfulAt,
            followThrough: stalledMatch,
          },
          {
            matchId: 'match-2',
            partnerName: 'Taylor',
            lastActivityAt: urgentMatch.lastMeaningfulAt,
            followThrough: urgentMatch,
          },
        ],
      }),
    );

    expect(summary.focusMatchId).toBe('match-2');
    expect(summary.focusMatchLabel).toBe('Taylor');
    expect(summary.primaryStatus).toBe('date_day_attention');
    expect(summary.trajectory).toContain('Taylor');
  });
});
