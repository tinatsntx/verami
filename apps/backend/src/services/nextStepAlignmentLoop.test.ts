import { describe, expect, it } from 'vitest';

import {
  buildDashboardNextStepSummary,
  buildNextStepLoopSummary,
  normalizeNextStepIntent,
  serializeNextStepViewerState,
} from './nextStepAlignmentLoop';

describe('nextStepAlignmentLoop', () => {
  const baseParams = {
    matchStatus: 'chat_open',
    hasPlan: true,
    planStatus: 'confirmed',
    planStartsAt: '2026-04-18T18:00:00.000Z',
    planUpdatedAt: '2026-04-18T12:00:00.000Z',
    participantIds: ['member-a', 'member-b'],
    memberNames: {
      'member-a': 'Alex',
      'member-b': 'Riley',
    },
    outcomes: [
      {
        userId: 'member-a',
        viewedAt: '2026-04-18T20:00:00.000Z',
        intent: 'happened_and_interested' as const,
        respondedAt: '2026-04-18T20:00:00.000Z',
      },
      {
        userId: 'member-b',
        viewedAt: '2026-04-18T20:05:00.000Z',
        intent: 'happened_and_interested' as const,
        respondedAt: '2026-04-18T20:05:00.000Z',
      },
    ],
  };

  it('normalizes supported next-step intents', () => {
    expect(normalizeNextStepIntent(' help_me_plan_second_date ')).toBe('help_me_plan_second_date');
    expect(normalizeNextStepIntent('bogus')).toBeNull();
  });

  it('surfaces second-date_possible before the viewer saves a next-step intent', () => {
    const summary = buildNextStepLoopSummary({
      ...baseParams,
      nextSteps: [],
    });

    expect(summary?.status).toBe('second_date_possible');
    expect(summary?.recommendsSecondDateAssist).toBe(true);
    expect(summary?.waitingOnReviewMemberIds).toEqual(['member-a', 'member-b']);
  });

  it('upgrades to ready_for_second_date_proposal once a current second-date help intent is saved', () => {
    const summary = buildNextStepLoopSummary({
      ...baseParams,
      nextSteps: [
        {
          userId: 'member-a',
          viewedAt: '2026-04-18T20:30:00.000Z',
          intent: 'help_me_plan_second_date' as const,
          respondedAt: '2026-04-18T20:30:00.000Z',
        },
      ],
    });

    expect(summary?.status).toBe('ready_for_second_date_proposal');
    expect(summary?.secondDateHelpMemberIds).toEqual(['member-a']);
    expect(summary?.memberStates[0]?.wantsSecondDateHelp).toBe(true);
  });

  it('keeps the public next-step state in a soft-hold lane without leaking counterpart detail', () => {
    const summary = buildDashboardNextStepSummary({
      ...baseParams,
      viewerId: 'member-a',
      outcomes: [
        baseParams.outcomes[0],
        {
          userId: 'member-b',
          viewedAt: '2026-04-18T20:05:00.000Z',
          intent: 'happened_not_sure' as const,
          respondedAt: '2026-04-18T20:05:00.000Z',
        },
      ],
      nextSteps: [],
    });

    expect(summary?.status).toBe('keep_it_light_for_now');
    expect(summary?.title).toContain('Keep this light');
  });

  it('marks review gating before the viewer can answer the next-step loop', () => {
    const viewerState = serializeNextStepViewerState({
      ...baseParams,
      viewerId: 'member-a',
      nextSteps: [],
    });

    expect(viewerState).toEqual(
      expect.objectContaining({
        needsReview: true,
        canRespond: false,
        intent: null,
      }),
    );
  });

  it('turns safety follow-up into a support-first next-step state', () => {
    const summary = buildDashboardNextStepSummary({
      ...baseParams,
      viewerId: 'member-a',
      outcomes: [
        {
          userId: 'member-a',
          viewedAt: '2026-04-18T20:00:00.000Z',
          intent: 'felt_unsafe' as const,
          respondedAt: '2026-04-18T20:00:00.000Z',
        },
        baseParams.outcomes[1],
      ],
      nextSteps: [],
    });

    expect(summary?.status).toBe('safety_follow_up_active');
    expect(summary?.showSafetyReminder).toBe(true);
  });
});
