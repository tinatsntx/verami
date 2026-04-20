import { describe, expect, it } from 'vitest';

import type { DashboardMatchPlan } from '../api/dashboard';
import { buildNextStepAlignmentModel } from './nextStepAlignment';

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
      viewedAt: '2030-04-20T18:10:00.000Z',
      kind: 'still_on',
      signaledAt: '2030-04-20T18:12:00.000Z',
      needsCheckIn: false,
      needsRecovery: false,
    },
    viewerOutcomeResolution: {
      status: 'interested_in_second_date',
      viewedAt: '2030-04-20T18:30:00.000Z',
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

describe('buildNextStepAlignmentModel', () => {
  it('returns null when there is no active next-step summary', () => {
    expect(
      buildNextStepAlignmentModel({
        partnerName: 'Ari',
        matchId: 'match-1',
        plan: buildPlan(),
      }),
    ).toBeNull();
  });

  it('builds a second-date proposal model from persisted viewer intent', () => {
    const model = buildNextStepAlignmentModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      plan: buildPlan({
        viewerNextStep: {
          viewedAt: '2030-04-20T19:00:00.000Z',
          intent: 'help_me_plan_second_date',
          respondedAt: '2030-04-20T19:05:00.000Z',
          needsReview: false,
          canRespond: true,
          wantsSecondDateHelp: true,
          wantsMoreChatFirst: false,
          wantsToPause: false,
          wantsClosureHelp: false,
          wantsConciergeHelp: false,
        },
        nextStepAlignment: {
          status: 'ready_for_second_date_proposal',
          title: 'You are ready to shape a second-date ask',
          summary:
            'Your private next-step choice is on file, and the shared post-date signals support one low-pressure second-date proposal.',
          recommendedAction:
            'Keep the ask specific, public, and easy to answer. Concierge can help you word it without overcommitting.',
          showSafetyReminder: false,
        },
      }),
    });

    expect(model?.state).toBe('ready_for_second_date_proposal');
    expect(model?.primaryAction?.label).toBe('Draft second-date help');
    expect(model?.currentIntent).toBe('help_me_plan_second_date');
    expect(model?.notes).toContain('Saved choice: Help Me Plan Second Date');
  });

  it('keeps the safety path support-first', () => {
    const model = buildNextStepAlignmentModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      plan: buildPlan({
        viewerNextStep: {
          viewedAt: '2030-04-20T19:00:00.000Z',
          intent: 'i_need_concierge_help',
          respondedAt: '2030-04-20T19:05:00.000Z',
          needsReview: false,
          canRespond: true,
          wantsSecondDateHelp: false,
          wantsMoreChatFirst: false,
          wantsToPause: false,
          wantsClosureHelp: false,
          wantsConciergeHelp: true,
        },
        nextStepAlignment: {
          status: 'safety_follow_up_active',
          title: 'Keep the next step support-first',
          summary:
            'If anything felt off or unsafe, you do not need to keep engaging just to create closure.',
          recommendedAction:
            'Use concierge or support before any further contact, and keep block/report tools within reach if the conversation is still open.',
          showSafetyReminder: true,
        },
      }),
    });

    expect(model?.state).toBe('safety_follow_up_active');
    expect(model?.showSafetyReminder).toBe(true);
    expect(model?.primaryAction?.label).toBe('Ask concierge for help');
  });
});
