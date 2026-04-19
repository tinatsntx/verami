import { describe, expect, it } from 'vitest';

import { buildMatchOutcomeModel, buildMatchPlanModel } from './planJourney';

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
          connection: 4,
          logistics: 4,
          feltSafe: 5,
          notes: null,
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

  it('derives a pending private check-in for an upcoming confirmed plan', () => {
    const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const model = buildMatchOutcomeModel({
      partnerName: 'Ari',
      matchId: 'match-1',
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
        lastActivityAt: new Date().toISOString(),
      },
    });

    expect(model?.state).toBe('plan_confirmed_waiting_for_check_in');
    expect(model?.reliabilityStatus).toBe('pending_check_in');
    expect(model?.visibilityNote).toContain('not a public badge');
  });

  it('derives a safety follow-up when the private check-in flags low safety', () => {
    const startsAt = new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString();
    const model = buildMatchOutcomeModel({
      partnerName: 'Ari',
      matchId: 'match-1',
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
          followUpInterest: 'no',
          connection: 2,
          logistics: 2,
          feltSafe: 1,
          notes: 'I do not want to reopen this.',
        },
      },
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
        lastActivityAt: startsAt,
      },
    });

    expect(model?.state).toBe('safety_follow_up_recommended');
    expect(model?.reliabilityStatus).toBe('safety_follow_up');
    expect(model?.privateNotes).toBe('I do not want to reopen this.');
  });

  it('recognizes when the conversation resumed after the scheduled time', () => {
    const startsAt = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
    const model = buildMatchOutcomeModel({
      partnerName: 'Ari',
      matchId: 'match-1',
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
          connection: 4,
          logistics: 4,
          feltSafe: 5,
          notes: null,
        },
      },
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
        lastActivityAt: new Date().toISOString(),
      },
    });

    expect(model?.state).toBe('conversation_resumed_after_plan');
    expect(model?.reliabilityStatus).toBe('follow_up_recommended');
    expect(model?.conciergeBrief.bullets).toContain('Messages resumed after the scheduled time.');
  });

  it('calls out when the plan cooled off without a saved reflection', () => {
    const startsAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const model = buildMatchOutcomeModel({
      partnerName: 'Ari',
      matchId: 'match-1',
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
        lastActivityAt: new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString(),
      },
    });

    expect(model?.state).toBe('conversation_went_cold_after_plan');
    expect(model?.reliabilityStatus).toBe('cooled_after_plan');
    expect(model?.summary).toContain('still no visible follow-up');
  });

  it('respects a null messages path override for inline message-page plan cards', () => {
    const startsAt = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
    const model = buildMatchPlanModel({
      partnerName: 'Ari',
      matchId: 'match-1',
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
      paths: {
        messages: null,
      },
    });

    expect(model.nextAction?.label).toBe('Open messages');
    expect(model.nextAction?.href).toBeNull();
  });
});
