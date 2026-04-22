import { describe, expect, it } from 'vitest';

import type { DashboardMatchPlan } from '../api/dashboard';
import { buildOutcomeResolutionModel } from './outcomeResolution';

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
      viewedAt: null,
      kind: null,
      signaledAt: null,
      needsCheckIn: false,
      needsRecovery: false,
    },
    viewerOutcomeResolution: {
      status: 'awaiting_my_outcome_resolution',
      viewedAt: null,
      intent: null,
      respondedAt: null,
      needsResponse: true,
      needsRecovery: false,
      needsSafetyFollowUp: false,
    },
    viewerNextStep: null,
    nextStepAlignment: null,
    ...overrides,
  };
}

describe('buildOutcomeResolutionModel', () => {
  it('returns null when there is no active private outcome loop', () => {
    expect(
      buildOutcomeResolutionModel({
        partnerName: 'Ari',
        plan: buildPlan({ viewerOutcomeResolution: null }),
      }),
    ).toBeNull();
  });

  it('requires a review step before the member saves a private outcome', () => {
    const model = buildOutcomeResolutionModel({
      partnerName: 'Ari',
      plan: buildPlan(),
    });

    expect(model?.state).toBe('awaiting_my_outcome_resolution');
    expect(model?.title).toContain('Review the private outcome loop');
    expect(model?.canMarkViewed).toBe(true);
    expect(model?.canRespond).toBe(false);
  });

  it('keeps a second-date signal private and non-deterministic', () => {
    const model = buildOutcomeResolutionModel({
      partnerName: 'Ari',
      plan: buildPlan({
        viewerOutcomeResolution: {
          status: 'interested_in_second_date',
          viewedAt: '2030-04-20T18:30:00.000Z',
          intent: 'happened_and_interested',
          respondedAt: '2030-04-20T18:35:00.000Z',
          needsResponse: false,
          needsRecovery: false,
          needsSafetyFollowUp: false,
        },
      }),
    });

    expect(model?.state).toBe('interested_in_second_date');
    expect(model?.currentIntent).toBe('happened_and_interested');
    expect(model?.canMarkViewed).toBe(false);
    expect(model?.canRespond).toBe(true);
    expect(model?.summary).toContain('does not assume the other member feels the same');
  });
});
