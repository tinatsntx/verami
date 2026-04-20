import { describe, expect, it } from 'vitest';

import type { DashboardMatchPlan } from '../api/dashboard';
import { buildDateDayModel } from './dateDayJourney';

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
    viewerResponse: null,
    viewerDayOf: {
      status: 'day_of_check_in_needed',
      viewedAt: null,
      kind: null,
      signaledAt: null,
      needsCheckIn: true,
      needsRecovery: false,
    },
    ...overrides,
  };
}

describe('buildDateDayModel', () => {
  it('surfaces a same-day check-in prompt when the plan window is live', () => {
    const model = buildDateDayModel({
      partnerName: 'Ari',
      plan: buildPlan(),
    });

    expect(model?.state).toBe('day_of_check_in_needed');
    expect(model?.title).toContain('Same-day check-in');
    expect(model?.canMarkViewed).toBe(true);
    expect(model?.canSignal).toBe(true);
  });

  it('keeps recovery language truthful after a same-day blocker is saved', () => {
    const model = buildDateDayModel({
      partnerName: 'Ari',
      plan: buildPlan({
        viewerDayOf: {
          status: 'running_late_or_change_requested',
          viewedAt: '2030-04-20T17:00:00.000Z',
          kind: 'need_new_time',
          signaledAt: '2030-04-20T17:05:00.000Z',
          needsCheckIn: true,
          needsRecovery: true,
        },
      }),
    });

    expect(model?.state).toBe('running_late_or_change_requested');
    expect(model?.summary).toContain('not solid as written');
    expect(model?.notes).toContain('Latest signal: Need New Time');
  });
});
