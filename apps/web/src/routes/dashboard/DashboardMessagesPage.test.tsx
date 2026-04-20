import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as dashboardApi from '../../api/dashboard';
import * as matchesApi from '../../api/matches';
import { DashboardMessagesPage } from './DashboardMessagesPage';

const fetchDashboardSummaryMock = vi.spyOn(dashboardApi, 'fetchDashboardSummary');
const fetchConciergeThreadMock = vi.spyOn(dashboardApi, 'fetchConciergeThread');
const sendConciergeMessageMock = vi.spyOn(dashboardApi, 'sendConciergeMessage');
const fetchDashboardMatchProfileMock = vi.spyOn(dashboardApi, 'fetchDashboardMatchProfile');
const logDashboardDateDayViewedMock = vi.spyOn(dashboardApi, 'logDashboardDateDayViewed');
const logDashboardJourneyExperimentExposureMock = vi.spyOn(
  dashboardApi,
  'logDashboardJourneyExperimentExposure',
);
const logDashboardOutcomeResolutionViewedMock = vi.spyOn(
  dashboardApi,
  'logDashboardOutcomeResolutionViewed',
);
const logDashboardWarmIntroViewedMock = vi.spyOn(dashboardApi, 'logDashboardWarmIntroViewed');
const logDashboardPlanResponseViewedMock = vi.spyOn(dashboardApi, 'logDashboardPlanResponseViewed');
const respondToDashboardPlanMock = vi.spyOn(dashboardApi, 'respondToDashboardPlan');
const respondToDashboardWarmIntroMock = vi.spyOn(dashboardApi, 'respondToDashboardWarmIntro');
const signalDashboardMatchDateDayMock = vi.spyOn(dashboardApi, 'signalDashboardMatchDateDay');
const submitDashboardOutcomeResolutionMock = vi.spyOn(
  dashboardApi,
  'submitDashboardOutcomeResolution',
);
const submitDashboardMatchPlanFeedbackMock = vi.spyOn(
  dashboardApi,
  'submitDashboardMatchPlanFeedback',
);
const fetchMatchChatMessagesMock = vi.spyOn(matchesApi, 'fetchMatchChatMessages');

function buildPlan(
  overrides: Partial<dashboardApi.DashboardMatchPlan> = {},
): dashboardApi.DashboardMatchPlan {
  return {
    id: 'plan-1',
    status: 'confirmed',
    activity: 'Coffee',
    venue: 'Bishop Arts',
    startsAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
    isPast: false,
    currentUserFeedback: null,
    viewerResponse: null,
    viewerDayOf: {
      status: 'plan_upcoming',
      viewedAt: null,
      kind: null,
      signaledAt: null,
      needsCheckIn: false,
      needsRecovery: false,
    },
    viewerOutcomeResolution: null,
    outcomeAlignment: null,
    viewerNextStep: null,
    nextStepAlignment: null,
    ...overrides,
  };
}

function buildOutcomeAlignment(
  overrides: Partial<NonNullable<dashboardApi.DashboardMatchPlan['outcomeAlignment']>> = {},
): NonNullable<dashboardApi.DashboardMatchPlan['outcomeAlignment']> {
  return {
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
    ...overrides,
  };
}

function buildViewerResponse(
  overrides: Partial<NonNullable<dashboardApi.DashboardMatchPlan['viewerResponse']>> = {},
): NonNullable<dashboardApi.DashboardMatchPlan['viewerResponse']> {
  return {
    status: 'awaiting_my_plan_response',
    viewedAt: null,
    intent: null,
    respondedAt: null,
    needsResponse: true,
    needsRecovery: false,
    ...overrides,
  };
}

function buildOutcomeResolution(
  overrides: Partial<NonNullable<dashboardApi.DashboardMatchPlan['viewerOutcomeResolution']>> = {},
): NonNullable<dashboardApi.DashboardMatchPlan['viewerOutcomeResolution']> {
  return {
    status: 'awaiting_my_outcome_resolution',
    viewedAt: null,
    intent: null,
    respondedAt: null,
    needsResponse: true,
    needsRecovery: false,
    needsSafetyFollowUp: false,
    ...overrides,
  };
}

function buildWarmIntro(): dashboardApi.DashboardWarmIntroPacket {
  return {
    id: 'warm-intro-1',
    status: 'ready',
    audience: 'both',
    headline: 'Ari is already warm enough for a simple first move.',
    whyThisCouldWork: [
      'Both members already exchanged live messages.',
      'The fit is strong enough to keep the next step public and easy.',
    ],
    conversationStarter: 'Ask what a low-pressure first date looks like for them this week.',
    goodNextStep: 'Keep the reply simple, then narrow to one public plan idea.',
    safetyNote: 'Stay with public first-date settings until the details feel clear.',
    updatedAt: new Date().toISOString(),
    viewerState: {
      lifecycleStatus: 'intro_response_needed',
      viewedAt: new Date().toISOString(),
      responseIntent: null,
      respondedAt: null,
    },
    resolution: {
      status: 'intro_pending_response',
      waitingOn: 'viewer',
      otherMemberResponded: false,
      otherMemberViewedAt: null,
      otherMemberRespondedAt: null,
      mutualInterest: false,
      openerReady: false,
      openerSentOrChatStarted: false,
      viewerAskedForHelp: false,
      closedReason: null,
      conversationStartedAt: null,
      lastMessageAt: null,
    },
  };
}

function buildExperiments(): dashboardApi.DashboardMatchExperiments {
  return {
    warmIntroGuidance: {
      key: 'warm_intro_guidance_v1',
      variant: 'affirming_bridge',
      copyFamily: 'affirming',
    },
    conversationReengagement: {
      key: 'conversation_reengagement_v1',
      variant: 'gentle_reconnect',
      copyFamily: 'gentle',
    },
    proposalAssist: {
      key: 'proposal_assist_v1',
      variant: 'specific_proposal',
      copyFamily: 'specific',
    },
  };
}

function buildSummary(
  plan: dashboardApi.DashboardMatchPlan | null = null,
  warmIntro: dashboardApi.DashboardWarmIntroPacket | null = null,
  experiments: dashboardApi.DashboardMatchExperiments | null = null,
  chemistryRerank: dashboardApi.DashboardChemistryRerankSummary | null = null,
): dashboardApi.DashboardSummary {
  const now = new Date().toISOString();
  return {
    ok: true,
    user: { id: 'user-1', name: 'Casey', email: 'casey@example.com' },
    launchGate: { mode: 'IN_PILOT', checkedAt: now },
    intake: { status: 'submitted', lastUpdatedAt: now },
    nextBestActions: [],
    profileReadinessPercent: 90,
    relationshipProfile: {
      band: 'HIGH_SIGNAL',
      overallScore: 82,
      trustScore: 84,
      outcomeScore: 70,
      explicitSignals: {
        relationshipIntent: 'long_term',
        valuesCount: 2,
        interestsCount: 2,
        dealbreakerCount: 1,
        politicsConsent: false,
      },
      verification: {
        phoneVerified: true,
        selfieApproved: true,
        faceCheckPassed: true,
      },
      chemistry: {
        status: 'ready',
        hasInsights: true,
        tagCount: 3,
      },
      rcfa: {
        status: 'COMPLETE',
        interpretability: 'INTERPRETABLE',
        dataQualityScore: 88,
        highlights: ['Consistent answers'],
      },
      behavior: {
        activeDays30: 10,
        chatsOpened30: 4,
        messagesSent30: 12,
        successfulDates90: 1,
        noShowOrFailedDates90: 0,
        reportsAgainst90: 0,
        outcomeScore: 70,
      },
      summaryBullets: ['Strong trust and profile signal.'],
    },
    profile: {
      snapshotSummary: {
        relationshipIntent: 'long_term',
        ageRange: { min: 30, max: 42 },
        distanceKm: 25,
        values: ['kindness', 'humor'],
        interests: ['music', 'coffee'],
        dealbreakers: ['smoking'],
        politicsConsent: false,
        politics: null,
      },
      photos: [],
      photoCount: 2,
      photoLimit: 9,
    },
    verification: {
      phoneVerified: true,
      phoneVerifiedAt: now,
      selfieStatus: 'approved',
      selfieReviewReason: null,
    },
    membership: {
      status: 'active_paid',
      tier: 'MEMBER',
      membershipSource: 'PAYPAL',
      membershipActiveUntil: null,
      paypalSubscriptionId: 'sub_123',
    },
    dateStakes: {
      pendingCount: 0,
      activeCount: 0,
    },
    counts: {
      unreadMessages: 0,
      newMatches: 1,
    },
    messages: {
      concierge: {
        threadId: 'concierge-thread',
        lastMessage: {
          role: 'assistant',
          text: 'I can help with your next message or a date plan.',
          createdAt: now,
        },
      },
      matches: [
        {
          matchId: 'match-1',
          partnerId: 'partner-1',
          partnerName: 'Ari',
          status: 'chat_open',
          createdAt: now,
          closesAt: null,
          introWindowClosed: false,
          unread: false,
          chemistryRerank,
          warmIntro,
          lastMessage: {
            id: 'message-1',
            text: 'Thursday after work feels easy for me.',
            createdAt: now,
          },
          plan,
          experiments: experiments ?? undefined,
        },
      ],
    },
    operatingMetrics: {
      personal: {
        userId: 'user-1',
        activeDays30: 10,
        chatsOpened30: 4,
        messagesSent30: 12,
        successfulDates90: 1,
        noShowOrFailedDates90: 0,
        reportsAgainst90: 0,
        outcomeScore: 70,
      },
      system: {
        windowDays: 28,
        verifiedActiveUsers: 10,
        chatsOpened: 7,
        matchesWithFirstMessage: 6,
        successfulDates: 2,
        positiveFeedbackCount: 1,
        hardNoFeedbackCount: 1,
        successfulDatesPer100VerifiedActiveUsers: 20,
      },
    },
    matchDrop: null,
  };
}

function buildMatchProfile(
  plan: dashboardApi.DashboardMatchPlan | null = null,
  warmIntro: dashboardApi.DashboardWarmIntroPacket | null = null,
  experiments: dashboardApi.DashboardMatchExperiments | null = null,
  chemistryRerank: dashboardApi.DashboardChemistryRerankSummary | null = null,
): dashboardApi.DashboardMatchProfile {
  return {
    matchId: 'match-1',
    partnerId: 'partner-1',
    status: 'chat_open',
    displayName: 'Ari',
    age: 33,
    city: 'Dallas',
    state: 'TX',
    bio: 'Direct, playful, and ready to meet in person.',
    photos: [],
    dateStake: null,
    plan,
    warmIntro,
    chemistryRerank,
    experiments: experiments ?? undefined,
    snapshotSummary: {
      relationshipIntent: 'long_term',
      ageRange: { min: 30, max: 42 },
      distanceKm: 20,
      values: ['kindness', 'humor'],
      interests: ['coffee', 'music'],
      dealbreakers: ['smoking'],
      politicsConsent: false,
      politics: null,
    },
  };
}

describe('DashboardMessagesPage', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
    });
    fetchDashboardSummaryMock.mockReset();
    fetchConciergeThreadMock.mockReset();
    sendConciergeMessageMock.mockReset();
    fetchDashboardMatchProfileMock.mockReset();
    logDashboardDateDayViewedMock.mockReset();
    logDashboardJourneyExperimentExposureMock.mockReset();
    logDashboardOutcomeResolutionViewedMock.mockReset();
    logDashboardWarmIntroViewedMock.mockReset();
    logDashboardPlanResponseViewedMock.mockReset();
    respondToDashboardPlanMock.mockReset();
    respondToDashboardWarmIntroMock.mockReset();
    signalDashboardMatchDateDayMock.mockReset();
    fetchMatchChatMessagesMock.mockReset();
    submitDashboardOutcomeResolutionMock.mockReset();
    submitDashboardMatchPlanFeedbackMock.mockReset();

    fetchDashboardSummaryMock.mockResolvedValue(buildSummary());
    fetchConciergeThreadMock.mockResolvedValue({
      ok: true,
      thread: { id: 'concierge-thread', messages: [] },
    });
    fetchDashboardMatchProfileMock.mockResolvedValue(buildMatchProfile());
    logDashboardJourneyExperimentExposureMock.mockResolvedValue({ ok: true });
    logDashboardDateDayViewedMock.mockResolvedValue({
      ok: true,
      plan: buildPlan({
        viewerDayOf: {
          status: 'day_of_check_in_needed',
          viewedAt: new Date().toISOString(),
          kind: null,
          signaledAt: null,
          needsCheckIn: true,
          needsRecovery: false,
        },
      }),
    });
    logDashboardWarmIntroViewedMock.mockResolvedValue({ ok: true, warmIntro: buildWarmIntro() });
    logDashboardPlanResponseViewedMock.mockResolvedValue({
      ok: true,
      plan: buildPlan({
        viewerResponse: buildViewerResponse({
          status: 'plan_response_ready',
          viewedAt: new Date().toISOString(),
        }),
      }),
    });
    logDashboardOutcomeResolutionViewedMock.mockResolvedValue({
      ok: true,
      plan: buildPlan({
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        isPast: true,
        viewerOutcomeResolution: buildOutcomeResolution({
          status: 'outcome_resolution_ready',
          viewedAt: new Date().toISOString(),
        }),
      }),
    });
    respondToDashboardPlanMock.mockResolvedValue({
      ok: true,
      plan: buildPlan({
        viewerResponse: buildViewerResponse({
          status: 'not_ready_to_confirm',
          viewedAt: new Date().toISOString(),
          intent: 'ask_concierge_for_help',
          respondedAt: new Date().toISOString(),
          needsResponse: false,
          needsRecovery: true,
        }),
      }),
    });
    respondToDashboardWarmIntroMock.mockResolvedValue({ ok: true, warmIntro: buildWarmIntro() });
    signalDashboardMatchDateDayMock.mockResolvedValue({
      ok: true,
      plan: buildPlan({
        viewerDayOf: {
          status: 'needs_day_of_help',
          viewedAt: new Date().toISOString(),
          kind: 'help_me',
          signaledAt: new Date().toISOString(),
          needsCheckIn: true,
          needsRecovery: true,
        },
      }),
    });
    submitDashboardOutcomeResolutionMock.mockResolvedValue({
      ok: true,
      plan: buildPlan({
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        isPast: true,
        viewerOutcomeResolution: buildOutcomeResolution({
          status: 'interested_in_second_date',
          viewedAt: new Date().toISOString(),
          intent: 'happened_and_interested',
          respondedAt: new Date().toISOString(),
          needsResponse: false,
        }),
      }),
    });
    fetchMatchChatMessagesMock.mockResolvedValue({
      ok: true,
      chat: {
        matchId: 'match-1',
        youConfirmed: true,
        themConfirmed: true,
        canChat: true,
        chatOpenedAt: new Date().toISOString(),
        closesAt: null,
        windowClosed: false,
        lastMessage: {
          body: 'Thursday after work feels easy for me.',
          senderId: 'partner-1',
          createdAt: new Date().toISOString(),
        },
      },
      messages: [
        {
          id: 'message-1',
          senderId: 'user-1',
          body: 'I’d be up for meeting this week.',
          createdAt: new Date().toISOString(),
          isYou: true,
        },
        {
          id: 'message-2',
          senderId: 'partner-1',
          body: 'Thursday after work feels easy for me.',
          createdAt: new Date().toISOString(),
          isYou: false,
        },
      ],
    });
    sendConciergeMessageMock.mockResolvedValue({
      ok: true,
      assistantText: 'Here is a simple date plan.',
      suggestions: ['Thursday coffee near Bishop Arts?'],
      threadMessage: {
        id: 'thread-message-1',
        role: 'assistant',
        text: 'Here is a simple date plan.',
        createdAt: new Date().toISOString(),
      },
    });
    submitDashboardMatchPlanFeedbackMock.mockResolvedValue({
      ok: true,
      plan: buildPlan({
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        isPast: true,
        currentUserFeedback: {
          id: 'feedback-1',
          submittedAt: new Date().toISOString(),
          followUpInterest: 'yes',
          connection: 4,
          logistics: 4,
          feltSafe: 5,
          notes: 'Clear follow-through and easy conversation.',
        },
      }),
    });
  });

  it('shows the next-step module and routes planning help through concierge', async () => {
    render(
      <MemoryRouter initialEntries={['/dashboard/messages?tab=matches&matchId=match-1']}>
        <DashboardMessagesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('What happens next')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('This match is ready for a concrete next step')).toBeInTheDocument();
      expect(screen.getByText('Plan readiness')).toBeInTheDocument();
      expect(
        screen.getByText('Keep the conversation simple before you suggest a plan'),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Move chat into a plan' })).toBeInTheDocument();
      const stakeLinks = screen.getAllByRole('link', { name: 'Open Date Stakes' });
      expect(
        stakeLinks.some(
          (link) => link.getAttribute('href') === '/dashboard/stakes?matchId=match-1',
        ),
      ).toBe(true);
    });

    await userEvent.click(screen.getByRole('button', { name: 'Move chat into a plan' }));

    await waitFor(() => {
      expect(sendConciergeMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'planner',
          text: expect.stringContaining('Ari'),
          context: expect.objectContaining({
            source: 'dashboard_messages_next_step',
            planningState: 'ready_for_next_step_planning',
          }),
        }),
      );
    });

    sendConciergeMessageMock.mockClear();

    await userEvent.click(screen.getByRole('button', { name: 'Ask concierge for a bridge' }));

    await waitFor(() => {
      expect(sendConciergeMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'coach',
          text: expect.stringContaining('Ari'),
          context: expect.objectContaining({
            source: 'dashboard_messages_plan_loop',
            planReadiness: expect.objectContaining({
              state: 'not_ready_for_plan',
              suggestedPromptFamily: 'keep_talking_bridge',
            }),
          }),
        }),
      );
    });
  });

  it('shows bounded chemistry guidance inside why Verami paired the match', async () => {
    const chemistryRerank: dashboardApi.DashboardChemistryRerankSummary = {
      eligible: true,
      applied: true,
      state: 'applied',
      reason: 'applied',
      confidenceBucket: 'high',
      boostBand: 'small',
    };
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary(null, null, null, chemistryRerank));
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(
      buildMatchProfile(null, null, null, chemistryRerank),
    );

    render(
      <MemoryRouter initialEntries={['/dashboard/messages?tab=matches&matchId=match-1']}>
        <DashboardMessagesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Why Verami paired you')).toBeInTheDocument();
    expect(
      screen.getByText('Optional chemistry settings lightly fine-tuned this curated match.'),
    ).toBeInTheDocument();
  });

  it('shows personal reminder utilities for an upcoming confirmed plan', async () => {
    const upcomingPlan = buildPlan();
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary(upcomingPlan));
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(buildMatchProfile(upcomingPlan));

    render(
      <MemoryRouter initialEntries={['/dashboard/messages?tab=matches&matchId=match-1']}>
        <DashboardMessagesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Plan utilities')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add calendar reminder' })).toHaveAttribute(
      'href',
      expect.stringContaining('calendar.google.com'),
    );
    expect(screen.getByRole('link', { name: 'Download .ics' })).toHaveAttribute(
      'download',
      'verami-plan-ari.ics',
    );
    expect(screen.getAllByText('Need to change plans?').length).toBeGreaterThan(0);
    expect(screen.getByText('What we learned')).toBeInTheDocument();
    expect(screen.getByText('Pending private check-in')).toBeInTheDocument();
    expect(screen.getByText('Private signal summary')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Draft a day-of follow-up' }));

    await waitFor(() => {
      expect(sendConciergeMessageMock).toHaveBeenCalledWith(
        expect.objectContaining({
          context: expect.objectContaining({
            source: 'dashboard_messages_plan_loop',
            outcomeMemory: expect.objectContaining({
              state: 'plan_confirmed_waiting_for_check_in',
              reliabilityStatus: 'pending_check_in',
            }),
          }),
        }),
      );
    });
  });

  it('captures same-day check-in and routes day-of help into concierge', async () => {
    const sameDayPlan = buildPlan({
      viewerDayOf: {
        status: 'day_of_check_in_needed',
        viewedAt: null,
        kind: null,
        signaledAt: null,
        needsCheckIn: true,
        needsRecovery: false,
      },
    });
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary(sameDayPlan));
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(buildMatchProfile(sameDayPlan));

    render(
      <MemoryRouter initialEntries={['/dashboard/messages?tab=matches&matchId=match-1']}>
        <DashboardMessagesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Same-day check-in is due with Ari')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'I reviewed the date-day check-in' }));
    await waitFor(() => {
      expect(logDashboardDateDayViewedMock).toHaveBeenCalledWith('match-1');
    });

    await userEvent.click(screen.getByRole('button', { name: /Need concierge help/i }));
    await waitFor(() => {
      expect(signalDashboardMatchDateDayMock).toHaveBeenCalledWith('match-1', 'help_me');
    });
    expect(await screen.findByRole('heading', { name: 'Verami Concierge' })).toBeInTheDocument();
    expect(screen.getByLabelText('Mode')).toHaveValue('planner');
    expect(
      screen.getByPlaceholderText('Ask Verami Concierge for coaching, comms, or planning help…'),
    ).toHaveValue(
      'Help me navigate a same-day blocker with Ari. Keep it calm, practical, and grounded in the current plan details.',
    );
  });

  it('lets the member submit a post-plan follow-through check-in', async () => {
    const pastPlan = buildPlan({
      startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
      isPast: true,
    });
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary(pastPlan));
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(buildMatchProfile(pastPlan));

    render(
      <MemoryRouter initialEntries={['/dashboard/messages?tab=matches&matchId=match-1']}>
        <DashboardMessagesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Private check-in')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remind me later' })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Interested in another date?'), 'yes');
    await userEvent.click(screen.getByRole('button', { name: 'Submit check-in' }));

    await waitFor(() => {
      expect(submitDashboardMatchPlanFeedbackMock).toHaveBeenCalledWith(
        'match-1',
        expect.objectContaining({
          followUpInterest: 'yes',
          connection: 4,
          logistics: 4,
          feltSafe: 5,
        }),
      );
    });
    expect(await screen.findByText('Your check-in: open to another date.')).toBeInTheDocument();
    expect(screen.getByText('Private signal summary')).toBeInTheDocument();
  });

  it('captures a plan response and routes concierge help through the shared recovery loop', async () => {
    const responsePlan = buildPlan({
      viewerResponse: buildViewerResponse(),
    });
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary(responsePlan));
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(buildMatchProfile(responsePlan));

    render(
      <MemoryRouter initialEntries={['/dashboard/messages?tab=matches&matchId=match-1']}>
        <DashboardMessagesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Review the latest plan with Ari')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'I reviewed the latest plan' }));

    await waitFor(() => {
      expect(logDashboardPlanResponseViewedMock).toHaveBeenCalledWith('match-1');
    });
    expect(await screen.findByText('Save your response')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Ask concierge for help/i }));

    await waitFor(() => {
      expect(respondToDashboardPlanMock).toHaveBeenCalledWith('match-1', 'ask_concierge_for_help');
    });
    expect(await screen.findByRole('heading', { name: 'Verami Concierge' })).toBeInTheDocument();
    expect(screen.getByLabelText('Mode')).toHaveValue('comms');
    expect(
      screen.getByPlaceholderText('Ask Verami Concierge for coaching, comms, or planning help…'),
    ).toHaveValue(
      'Help me respond to the current plan with Ari. I want a calm, honest next step that leaves room for a different time or more chat first.',
    );
  });

  it('captures an explicit outcome resolution and routes second-date help into concierge', async () => {
    const pastPlan = buildPlan({
      startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
      isPast: true,
      viewerOutcomeResolution: buildOutcomeResolution(),
    });
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary(pastPlan));
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(buildMatchProfile(pastPlan));

    render(
      <MemoryRouter initialEntries={['/dashboard/messages?tab=matches&matchId=match-1']}>
        <DashboardMessagesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Review the private outcome loop with Ari')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'I reviewed the private outcome loop' }),
    );

    await waitFor(() => {
      expect(logDashboardOutcomeResolutionViewedMock).toHaveBeenCalledWith('match-1');
    });
    expect(await screen.findByText('Save your private outcome')).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole('button', { name: /It happened, open to another date/i }),
    );

    await waitFor(() => {
      expect(submitDashboardOutcomeResolutionMock).toHaveBeenCalledWith(
        'match-1',
        'happened_and_interested',
      );
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Mode')).toHaveValue('comms');
      expect(
        screen.getByPlaceholderText('Ask Verami Concierge for coaching, comms, or planning help…'),
      ).toHaveValue(
        'Help me send a low-pressure second-date follow-up to Ari. Keep it grounded in the fact that the first plan already happened and do not assume they feel exactly the same.',
      );
    });
  });

  it('shows the warm intro card inside the match conversation rail and captures help requests', async () => {
    const warmIntro = buildWarmIntro();
    const experiments = buildExperiments();
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary(null, warmIntro, experiments));
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(
      buildMatchProfile(null, warmIntro, experiments),
    );

    render(
      <MemoryRouter initialEntries={['/dashboard/messages?tab=matches&matchId=match-1']}>
        <DashboardMessagesPage />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText('Ari is already warm enough for a simple first move.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Introduction status')).toBeInTheDocument();
    expect(screen.getByText('Decide what you want with Ari')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review intro' })).toHaveAttribute(
      'href',
      '/dashboard/messages?tab=matches&matchId=match-1',
    );
    expect(screen.getByText('Why this could work')).toBeInTheDocument();
    expect(screen.getByText('A good first topic')).toBeInTheDocument();
    expect(screen.getByText('Confidence-first framing')).toBeInTheDocument();
    expect(screen.getByText('Gentle reconnect framing')).toBeInTheDocument();
    expect(screen.getByText('Specific proposal framing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Help me open' })).toBeInTheDocument();

    await waitFor(() => {
      expect(logDashboardWarmIntroViewedMock).toHaveBeenCalledWith('match-1');
    });
    await waitFor(() => {
      expect(logDashboardJourneyExperimentExposureMock).toHaveBeenCalledWith('match-1', {
        key: 'warm_intro_guidance_v1',
        surface: 'dashboard_messages_warm_intro',
      });
      expect(logDashboardJourneyExperimentExposureMock).toHaveBeenCalledWith('match-1', {
        key: 'conversation_reengagement_v1',
        surface: 'dashboard_messages_conversation_momentum',
      });
      expect(logDashboardJourneyExperimentExposureMock).toHaveBeenCalledWith('match-1', {
        key: 'proposal_assist_v1',
        surface: 'dashboard_messages_plan_readiness',
      });
    });

    await userEvent.click(screen.getByRole('button', { name: 'Help me open' }));
    await waitFor(() => {
      expect(respondToDashboardWarmIntroMock).toHaveBeenCalledWith('match-1', 'need_help');
    });
  });

  it('shows member-safe mutual next-step guidance without leaking counterpart detail', async () => {
    const alignedPlan = buildPlan({
      startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
      isPast: true,
      viewerOutcomeResolution: buildOutcomeResolution({
        status: 'interested_in_second_date',
        viewedAt: new Date().toISOString(),
        intent: 'happened_and_interested',
        respondedAt: new Date().toISOString(),
        needsResponse: false,
        needsRecovery: false,
        needsSafetyFollowUp: false,
      }),
      outcomeAlignment: buildOutcomeAlignment(),
    });
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary(alignedPlan));
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(buildMatchProfile(alignedPlan));

    render(
      <MemoryRouter initialEntries={['/dashboard/messages?tab=matches&matchId=match-1']}>
        <DashboardMessagesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Ari mutual next step')).toBeInTheDocument();
    expect(screen.getByText('There is not clear mutual momentum yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pause for now' })).toHaveAttribute(
      'href',
      expect.stringContaining('/dashboard/messages?tab=concierge'),
    );
    expect(screen.queryByText(/they passed/i)).not.toBeInTheDocument();
  });
});
