import { describe, expect, it } from 'vitest';

import {
  buildDateDayLoopSummary,
  deriveDateDayState,
  serializeDateDayViewerState,
} from './dateDayLoop';

describe('dateDayLoop', () => {
  it('marks a plan inside the same-day window as needing a check-in', () => {
    const state = serializeDateDayViewerState({
      matchStatus: 'CHAT_OPEN',
      hasPlan: true,
      planStatus: 'CONFIRMED',
      planStartsAt: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
      planUpdatedAt: '2030-04-19T18:00:00.000Z',
      feedbackSubmitted: false,
      signal: null,
    });

    expect(state).toEqual({
      status: 'day_of_check_in_needed',
      viewedAt: null,
      kind: null,
      signaledAt: null,
      needsCheckIn: true,
      needsRecovery: false,
    });
  });

  it('marks a still-on signal as all set for the current plan', () => {
    const state = deriveDateDayState({
      matchStatus: 'CHAT_OPEN',
      hasPlan: true,
      planStatus: 'CONFIRMED',
      planStartsAt: '2030-04-20T18:00:00.000Z',
      planUpdatedAt: '2030-04-19T18:00:00.000Z',
      feedbackSubmitted: false,
      signal: {
        userId: 'member-a',
        viewedAt: '2030-04-19T18:05:00.000Z',
        kind: 'still_on',
        signaledAt: '2030-04-19T18:10:00.000Z',
      },
    });

    expect(state).toBe('all_set_for_plan');
  });

  it('summarizes recovery when a member asks for same-day help', () => {
    const summary = buildDateDayLoopSummary({
      matchStatus: 'CHAT_OPEN',
      hasPlan: true,
      planStatus: 'CONFIRMED',
      planStartsAt: '2030-04-20T18:00:00.000Z',
      planUpdatedAt: '2030-04-19T18:00:00.000Z',
      participantIds: ['member-a', 'member-b'],
      memberNames: {
        'member-a': 'Avery',
        'member-b': 'Jordan',
      },
      signals: [
        {
          userId: 'member-a',
          viewedAt: '2030-04-19T18:05:00.000Z',
          kind: 'still_on',
          signaledAt: '2030-04-19T18:10:00.000Z',
        },
        {
          userId: 'member-b',
          viewedAt: '2030-04-19T18:15:00.000Z',
          kind: 'help_me',
          signaledAt: '2030-04-19T18:20:00.000Z',
        },
      ],
    });

    expect(summary?.status).toBe('needs_day_of_help');
    expect(summary?.helpRequestedMemberIds).toEqual(['member-b']);
    expect(summary?.needsRecovery).toBe(true);
  });

  it('keeps a no-show signal above ordinary post-plan reflection', () => {
    const state = deriveDateDayState({
      matchStatus: 'CHAT_OPEN',
      hasPlan: true,
      planStatus: 'CONFIRMED',
      planStartsAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      planUpdatedAt: '2030-04-19T18:00:00.000Z',
      feedbackSubmitted: false,
      signal: {
        userId: 'member-a',
        viewedAt: '2030-04-20T19:05:00.000Z',
        kind: 'report_no_show',
        signaledAt: '2030-04-20T19:10:00.000Z',
      },
    });

    expect(state).toBe('possible_no_show_help_available');
  });

  it('ignores stale signals from before the current plan update', () => {
    const state = serializeDateDayViewerState({
      matchStatus: 'CHAT_OPEN',
      hasPlan: true,
      planStatus: 'CONFIRMED',
      planStartsAt: '2030-04-20T18:00:00.000Z',
      planUpdatedAt: '2030-04-19T18:30:00.000Z',
      feedbackSubmitted: false,
      signal: {
        userId: 'member-a',
        viewedAt: '2030-04-19T18:05:00.000Z',
        kind: 'running_late',
        signaledAt: '2030-04-19T18:10:00.000Z',
      },
    });

    expect(state?.status).toBe('plan_upcoming');
    expect(state?.kind).toBeNull();
    expect(state?.signaledAt).toBeNull();
  });
});
