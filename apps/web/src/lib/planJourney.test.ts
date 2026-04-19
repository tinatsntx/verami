import { describe, expect, it } from 'vitest';

import { buildMatchPlanModel } from './planJourney';

describe('buildMatchPlanModel', () => {
  it('surfaces a ready-to-confirm-plan state for a warm live conversation', () => {
    const model = buildMatchPlanModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
      },
    });

    expect(model.state).toBe('ready_to_confirm_plan');
    expect(model.canConfirmPlan).toBe(true);
    expect(model.quickStarts.map((item) => item.key)).toContain('draft_plan_confirmation');
    expect(model.recovery?.canEdit).toBe(true);
  });

  it('builds truthful calendar helpers for an upcoming confirmed plan', () => {
    const startsAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const model = buildMatchPlanModel({
      partnerName: 'Ari',
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Bishop Arts',
        startsAt,
        isPast: false,
        currentUserFeedback: null,
      },
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
      },
    });

    expect(model.state).toBe('plan_confirmed');
    expect(model.canConfirmPlan).toBe(false);
    expect(model.utility?.googleCalendarHref).toContain('calendar.google.com');
    expect(model.utility?.icsHref).toContain('data:text/calendar');
    expect(model.utility?.copyDetails).toContain('Personal reminder only');
  });

  it('shows an incomplete reminder state when a plan still lacks a time', () => {
    const model = buildMatchPlanModel({
      partnerName: 'Ari',
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Bishop Arts',
        startsAt: null,
        isPast: false,
        currentUserFeedback: null,
      },
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
      },
    });

    expect(model.state).toBe('plan_confirmed');
    expect(model.utility?.googleCalendarHref).toBeNull();
    expect(model.utility?.incompleteReason).toContain('confirmed time');
  });

  it('asks for follow-through after the scheduled time passes without inferring date completion', () => {
    const startsAt = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const model = buildMatchPlanModel({
      partnerName: 'Ari',
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Bishop Arts',
        startsAt,
        isPast: true,
        currentUserFeedback: null,
      },
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
      },
    });

    expect(model.state).toBe('follow_up_after_plan');
    expect(model.canSubmitFeedback).toBe(true);
    expect(model.summary).toContain('scheduled plan time');
    expect(model.reflection?.canRemindLater).toBe(true);
    expect(model.utility?.googleCalendarHref).toBeNull();
  });

  it('shows feedback submitted once a viewer check-in exists', () => {
    const startsAt = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
    const model = buildMatchPlanModel({
      partnerName: 'Ari',
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Bishop Arts',
        startsAt,
        isPast: true,
        currentUserFeedback: {
          id: 'feedback-1',
          submittedAt: new Date().toISOString(),
          followUpInterest: 'yes',
        },
      },
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
      },
    });

    expect(model.state).toBe('feedback_submitted');
    expect(model.canSubmitFeedback).toBe(false);
    expect(model.reflection?.title).toBe('Private check-in saved');
  });

  it('lets active stakes override the generic confirmed-plan state', () => {
    const startsAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const model = buildMatchPlanModel({
      partnerName: 'Ari',
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Bishop Arts',
        startsAt,
        isPast: false,
        currentUserFeedback: null,
      },
      dateStake: {
        id: 'stake-1',
        status: 'authorized',
        amountCents: 500,
        currency: 'USD',
        graceWindowHours: 4,
        ruleOutcome: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        authorizedAt: new Date().toISOString(),
        releasedAt: null,
        completedAt: null,
      },
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
      },
    });

    expect(model.state).toBe('stake_confirmed');
    expect(model.nextAction?.href).toContain('/dashboard/stakes');
    expect(model.recovery?.stakesHref).toContain('/dashboard/stakes');
  });
});
