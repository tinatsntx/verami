import { describe, expect, it } from 'vitest';

import type { DashboardMatchPlan } from '../api/dashboard';
import { buildOutcomeAlignmentModel } from './outcomeAlignment';

function buildPlan(overrides: Partial<DashboardMatchPlan> = {}): DashboardMatchPlan {
  return {
    id: 'plan-1',
    status: 'confirmed',
    activity: 'Coffee',
    venue: 'Bishop Arts',
    startsAt: '2030-04-20T18:00:00.000Z',
    updatedAt: '2030-04-19T18:00:00.000Z',
    isPast: true,
    currentUserFeedback: null,
    viewerResponse: null,
    viewerDayOf: {
      status: 'post_plan_reflection_ready',
      viewedAt: '2030-04-20T18:30:00.000Z',
      kind: 'still_on',
      signaledAt: '2030-04-20T18:31:00.000Z',
      needsCheckIn: false,
      needsRecovery: false,
    },
    viewerOutcomeResolution: {
      status: 'interested_in_second_date',
      viewedAt: '2030-04-20T18:32:00.000Z',
      intent: 'happened_and_interested',
      respondedAt: '2030-04-20T18:35:00.000Z',
      needsResponse: false,
      needsRecovery: false,
      needsSafetyFollowUp: false,
    },
    outcomeAlignment: null,
    viewerNextStep: null,
    nextStepAlignment: null,
    ...overrides,
  };
}

describe('buildOutcomeAlignmentModel', () => {
  it('returns null when there is no active mutual alignment summary', () => {
    expect(
      buildOutcomeAlignmentModel({
        partnerName: 'Ari',
        plan: buildPlan({ outcomeAlignment: null }),
      }),
    ).toBeNull();
  });

  it('offers a second-date draft when both sides are aligned', () => {
    const model = buildOutcomeAlignmentModel({
      partnerName: 'Ari',
      plan: buildPlan({
        outcomeAlignment: {
          status: 'mutual_second_date_ready',
          title: 'Both sides are open to another date',
          summary:
            'The private follow-through loop now shows clear mutual openness. Keep the next move simple, specific, and easy to answer.',
          recommendedAction:
            'Draft one low-pressure second-date message or ask concierge to help shape it.',
          canAskConciergeHelp: true,
          canDraftSecondDateMessage: true,
          canPause: false,
          canClose: true,
          showSafetyReminder: false,
        },
      }),
    });

    expect(model?.state).toBe('mutual_second_date_ready');
    expect(model?.primaryAction?.label).toBe('Draft second-date message');
    expect(model?.notes).toContain('Coffee • Bishop Arts');
    expect(model?.notes.some((note) => note.startsWith('Original plan:'))).toBe(true);
  });

  it('keeps an asymmetric outcome in the low-pressure help path', () => {
    const model = buildOutcomeAlignmentModel({
      partnerName: 'Ari',
      plan: buildPlan({
        outcomeAlignment: {
          status: 'one_sided_interest',
          title: 'There is not clear mutual momentum yet',
          summary:
            'You saved interest, but the post-plan signals are not aligned enough for a confident second-date push.',
          recommendedAction:
            'Keep it low-pressure, let it settle, or ask concierge to help word the next step without overcommitting.',
          canAskConciergeHelp: true,
          canDraftSecondDateMessage: false,
          canPause: true,
          canClose: true,
          showSafetyReminder: false,
        },
      }),
    });

    expect(model?.state).toBe('one_sided_interest');
    expect(model?.primaryAction?.label).toBe('Ask concierge for help');
    expect(model?.secondaryActions.map((action) => action.label)).toEqual([
      'Pause for now',
      'Close gracefully',
    ]);
    expect(model?.summary.toLowerCase()).not.toContain('passed');
  });
});
