import { describe, expect, it } from 'vitest';

import {
  buildPlanResponseLoopSummary,
  serializePlanResponseState,
} from './planResponseLoop';

describe('planResponseLoop', () => {
  it('marks an unseen active plan as awaiting response review', () => {
    const state = serializePlanResponseState({
      matchStatus: 'CHAT_OPEN',
      hasPlan: true,
      planStatus: 'CONFIRMED',
      planStartsAt: '2030-04-20T18:00:00.000Z',
      planUpdatedAt: '2030-04-19T18:00:00.000Z',
      feedbackSubmitted: false,
      response: null,
    });

    expect(state).toEqual({
      status: 'awaiting_my_plan_response',
      viewedAt: null,
      intent: null,
      respondedAt: null,
      needsResponse: true,
      needsRecovery: false,
    });
  });

  it('requires reconfirmation when the saved response is older than the current plan version', () => {
    const state = serializePlanResponseState({
      matchStatus: 'CHAT_OPEN',
      hasPlan: true,
      planStatus: 'CONFIRMED',
      planStartsAt: '2030-04-20T18:00:00.000Z',
      planUpdatedAt: '2030-04-19T19:00:00.000Z',
      feedbackSubmitted: false,
      response: {
        userId: 'member-a',
        viewedAt: '2030-04-19T18:05:00.000Z',
        intent: 'confirm_interest',
        respondedAt: '2030-04-19T18:10:00.000Z',
      },
    });

    expect(state?.status).toBe('reconfirming_plan');
    expect(state?.needsResponse).toBe(true);
  });

  it('summarizes recovery when one member needs a different time', () => {
    const summary = buildPlanResponseLoopSummary({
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
      responses: [
        {
          userId: 'member-a',
          viewedAt: '2030-04-19T18:05:00.000Z',
          intent: 'confirm_interest',
          respondedAt: '2030-04-19T18:10:00.000Z',
        },
        {
          userId: 'member-b',
          viewedAt: '2030-04-19T18:15:00.000Z',
          intent: 'need_different_time',
          respondedAt: '2030-04-19T18:20:00.000Z',
        },
      ],
    });

    expect(summary?.status).toBe('needs_new_time');
    expect(summary?.needsRecovery).toBe(true);
    expect(summary?.needsNewTimeMemberIds).toEqual(['member-b']);
    expect(summary?.confirmedMemberIds).toEqual(['member-a']);
  });
});
