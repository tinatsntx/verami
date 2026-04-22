import { describe, expect, it } from 'vitest';

import { buildPlanReadinessModel } from './planReadiness';

const now = new Date('2026-04-19T20:00:00.000Z');

function isoOffset(hours: number) {
  return new Date(now.getTime() + hours * 60 * 60 * 1000).toISOString();
}

describe('planReadiness', () => {
  it('marks a reciprocal thread as ready for a specific public proposal once the exchange is mature', () => {
    const model = buildPlanReadinessModel({
      partnerName: 'Ari',
      conversation: {
        status: 'chat_open',
        createdAt: isoOffset(-24),
        chatOpenedAt: isoOffset(-24),
        lastMessageAt: isoOffset(-1),
        messageCount: 6,
        viewerMessageCount: 3,
        otherMemberMessageCount: 3,
      },
    });

    expect(model.state).toBe('ready_for_specific_plan_proposal');
    expect(model.suggestedPromptFamily).toBe('specific_plan_proposal');
    expect(model.quickStarts.map((item) => item.label)).toContain('Draft a specific proposal');
  });

  it('stays at a light plan ask when the exchange is live but not fully mature', () => {
    const model = buildPlanReadinessModel({
      partnerName: 'Ari',
      conversation: {
        status: 'chat_open',
        createdAt: isoOffset(-12),
        chatOpenedAt: isoOffset(-12),
        lastMessageAt: isoOffset(-1),
        messageCount: 3,
        viewerMessageCount: 2,
        otherMemberMessageCount: 1,
      },
    });

    expect(model.state).toBe('ready_for_light_plan_ask');
    expect(model.suggestedPromptFamily).toBe('light_plan_ask');
  });

  it('switches to re-engage before proposal once the thread cools off', () => {
    const model = buildPlanReadinessModel({
      partnerName: 'Ari',
      conversation: {
        status: 'chat_open',
        createdAt: isoOffset(-120),
        chatOpenedAt: isoOffset(-120),
        lastMessageAt: isoOffset(-120),
        messageCount: 5,
        viewerMessageCount: 3,
        otherMemberMessageCount: 2,
      },
    });

    expect(model.state).toBe('reengage_before_proposal');
    expect(model.suggestedPromptFamily).toBe('reengagement_before_plan');
  });

  it('treats a live plan as the current path instead of suggesting another proposal', () => {
    const model = buildPlanReadinessModel({
      partnerName: 'Ari',
      conversation: {
        status: 'chat_open',
        createdAt: isoOffset(-24),
        chatOpenedAt: isoOffset(-24),
        lastMessageAt: isoOffset(-1),
        messageCount: 4,
        viewerMessageCount: 2,
        otherMemberMessageCount: 2,
      },
      plan: {
        status: 'confirmed',
        isPast: false,
        activity: 'Coffee',
        venue: 'Bishop Arts',
        startsAt: isoOffset(24),
      },
    });

    expect(model.state).toBe('plan_already_exists');
    expect(model.suggestedPromptFamily).toBe('plan_confirmation_nudge');
  });
});
