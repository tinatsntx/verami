import { describe, expect, it } from 'vitest';

import type { DashboardMatchPlan } from '../api/dashboard';
import { buildPlanResponseModel } from './planResponse';

function buildPlan(overrides: Partial<DashboardMatchPlan> = {}): DashboardMatchPlan {
  return {
    id: 'plan-1',
    status: 'confirmed',
    activity: 'Coffee',
    venue: 'Bishop Arts',
    startsAt: '2030-04-20T18:00:00.000Z',
    updatedAt: '2030-04-19T18:00:00.000Z',
    isPast: false,
    currentUserFeedback: null,
    viewerResponse: {
      status: 'awaiting_my_plan_response',
      viewedAt: null,
      intent: null,
      respondedAt: null,
      needsResponse: true,
      needsRecovery: false,
    },
    viewerDayOf: {
      status: 'plan_upcoming',
      viewedAt: null,
      kind: null,
      signaledAt: null,
      needsCheckIn: false,
      needsRecovery: false,
    },
    viewerOutcomeResolution: null,
    viewerNextStep: null,
    nextStepAlignment: null,
    ...overrides,
  };
}

describe('buildPlanResponseModel', () => {
  it('returns null when no viewer response loop is active', () => {
    expect(
      buildPlanResponseModel({
        partnerName: 'Ari',
        plan: buildPlan({ viewerResponse: null }),
      }),
    ).toBeNull();
  });

  it('asks the member to review the latest plan before answering', () => {
    const model = buildPlanResponseModel({
      partnerName: 'Ari',
      plan: buildPlan(),
    });

    expect(model?.state).toBe('awaiting_my_plan_response');
    expect(model?.title).toContain('Review the latest plan');
    expect(model?.canMarkViewed).toBe(true);
    expect(model?.canRespond).toBe(false);
  });

  it('keeps recovery options visible after a member asks for a different time', () => {
    const model = buildPlanResponseModel({
      partnerName: 'Ari',
      plan: buildPlan({
        viewerResponse: {
          status: 'needs_new_time',
          viewedAt: '2030-04-19T18:15:00.000Z',
          intent: 'need_different_time',
          respondedAt: '2030-04-19T18:20:00.000Z',
          needsResponse: false,
          needsRecovery: true,
        },
      }),
    });

    expect(model?.state).toBe('needs_new_time');
    expect(model?.currentIntent).toBe('need_different_time');
    expect(model?.canMarkViewed).toBe(false);
    expect(model?.canRespond).toBe(true);
    expect(model?.summary).toContain('one or two easier windows');
  });
});
