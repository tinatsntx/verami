import '@testing-library/jest-dom/vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as dashboardApi from '../../api/dashboard';
import { DashboardMatchesPage } from './DashboardMatchesPage';

vi.mock('../results/ResultsPage', () => ({
  ResultsPage: () => <div data-testid="results-page" />,
}));

const fetchDashboardSummaryMock = vi.spyOn(dashboardApi, 'fetchDashboardSummary');
const fetchDashboardMatchProfileMock = vi.spyOn(dashboardApi, 'fetchDashboardMatchProfile');
const fetchGodModeStatusMock = vi.spyOn(dashboardApi, 'fetchGodModeStatus');
const confirmDashboardMatchPlanMock = vi.spyOn(dashboardApi, 'confirmDashboardMatchPlan');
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
const respondToDashboardWarmIntroMock = vi.spyOn(dashboardApi, 'respondToDashboardWarmIntro');
const signalDashboardMatchDateDayMock = vi.spyOn(dashboardApi, 'signalDashboardMatchDateDay');
const submitDashboardOutcomeResolutionMock = vi.spyOn(
  dashboardApi,
  'submitDashboardOutcomeResolution',
);

function buildPlan(
  overrides: Partial<dashboardApi.DashboardMatchPlan> = {},
): dashboardApi.DashboardMatchPlan {
  return {
    id: 'plan-1',
    status: 'confirmed',
    activity: 'Coffee',
    venue: 'Bishop Arts',
    startsAt: '2026-04-19T23:30:00.000Z',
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

function buildWarmIntro(): dashboardApi.DashboardWarmIntroPacket {
  return {
    id: 'warm-intro-1',
    status: 'ready',
    audience: 'both',
    headline: 'This match already has enough signal to feel easy to start.',
    whyThisCouldWork: [
      'Both members want low-pressure first plans.',
      'Their stated values overlap on consistency and kindness.',
    ],
    conversationStarter: 'Ask what a simple first date looks like for them this week.',
    goodNextStep: 'Keep the first move to one easy question and one public plan idea.',
    safetyNote: 'Keep the first plan public until details feel settled.',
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
      concierge: null,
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
          messageCount: 4,
          viewerMessageCount: 2,
          otherMemberMessageCount: 2,
          warmIntro,
          chemistryRerank,
          lastMessage: {
            id: 'message-1',
            text: 'I’m free Thursday after work if that fits.',
            createdAt: now,
          },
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

describe('DashboardMatchesPage', () => {
  beforeEach(() => {
    fetchDashboardSummaryMock.mockReset();
    fetchDashboardMatchProfileMock.mockReset();
    fetchGodModeStatusMock.mockReset();
    confirmDashboardMatchPlanMock.mockReset();
    logDashboardDateDayViewedMock.mockReset();
    logDashboardJourneyExperimentExposureMock.mockReset();
    logDashboardOutcomeResolutionViewedMock.mockReset();
    logDashboardWarmIntroViewedMock.mockReset();
    respondToDashboardWarmIntroMock.mockReset();
    signalDashboardMatchDateDayMock.mockReset();
    submitDashboardOutcomeResolutionMock.mockReset();

    fetchDashboardSummaryMock.mockResolvedValue(buildSummary());
    fetchDashboardMatchProfileMock.mockResolvedValue(buildMatchProfile());
    fetchGodModeStatusMock.mockResolvedValue({ ok: true, enabled: false, tier: null });
    confirmDashboardMatchPlanMock.mockResolvedValue({
      ok: true,
      plan: buildPlan(),
    });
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
    logDashboardOutcomeResolutionViewedMock.mockResolvedValue({
      ok: true,
      plan: buildPlan({
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        isPast: true,
        viewerOutcomeResolution: {
          status: 'outcome_resolution_ready',
          viewedAt: new Date().toISOString(),
          intent: null,
          respondedAt: null,
          needsResponse: true,
          needsRecovery: false,
          needsSafetyFollowUp: false,
        },
      }),
    });
    logDashboardWarmIntroViewedMock.mockResolvedValue({ ok: true, warmIntro: buildWarmIntro() });
    respondToDashboardWarmIntroMock.mockResolvedValue({ ok: true, warmIntro: buildWarmIntro() });
    signalDashboardMatchDateDayMock.mockResolvedValue({
      ok: true,
      plan: buildPlan({
        viewerDayOf: {
          status: 'all_set_for_plan',
          viewedAt: new Date().toISOString(),
          kind: 'still_on',
          signaledAt: new Date().toISOString(),
          needsCheckIn: false,
          needsRecovery: false,
        },
      }),
    });
    submitDashboardOutcomeResolutionMock.mockResolvedValue({
      ok: true,
      plan: buildPlan({
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        isPast: true,
        viewerOutcomeResolution: {
          status: 'graceful_close',
          viewedAt: new Date().toISOString(),
          intent: 'happened_not_continuing',
          respondedAt: new Date().toISOString(),
          needsResponse: false,
          needsRecovery: false,
          needsSafetyFollowUp: false,
        },
      }),
    });
  });

  it('shows a prefetched introduction while the redundant selected-profile request is pending', async () => {
    const packet = buildWarmIntro();
    let resolvePrefetch!: (profile: dashboardApi.DashboardMatchProfile) => void;
    const prefetched = new Promise<dashboardApi.DashboardMatchProfile>((resolve) => { resolvePrefetch = resolve; });
    const pendingSelection = new Promise<dashboardApi.DashboardMatchProfile>(() => {});
    fetchDashboardSummaryMock.mockResolvedValue(buildSummary(packet));
    fetchDashboardMatchProfileMock.mockReturnValue(pendingSelection).mockReturnValueOnce(prefetched);

    render(
      <MemoryRouter initialEntries={['/dashboard/matches?matchId=match-1']}>
        <DashboardMatchesPage />
      </MemoryRouter>,
    );
    await waitFor(() => expect(fetchDashboardMatchProfileMock).toHaveBeenCalledTimes(2));
    await act(async () => resolvePrefetch(buildMatchProfile(null, packet)));

    expect(await screen.findByText('Direct, playful, and ready to meet in person.')).toBeVisible();
    expect(screen.getByText(packet.headline)).toBeVisible();
    expect(screen.queryByText('Loading profile…')).not.toBeInTheDocument();
  });

  it('shows match state, stake availability, and the next action in context', async () => {
    render(
      <MemoryRouter initialEntries={['/dashboard/matches?matchId=match-1']}>
        <DashboardMatchesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Matches')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: /Planning \(1\)/ }));
    expect(screen.getAllByText('Date Stakes available').length).toBeGreaterThan(0);
    expect(await screen.findByText('Plan loop', {}, { timeout: 5_000 })).toBeInTheDocument();
    expect(screen.getByText('Plan readiness')).toBeInTheDocument();
    expect(screen.getByText('This looks ready for a low-pressure next step')).toBeInTheDocument();
    expect(
      screen.getByText('Turn the warm conversation into one real next step'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open form' })).toBeInTheDocument();
    expect(screen.queryByText('What we learned')).not.toBeInTheDocument();
    const conciergeLink = await screen.findByRole(
      'link',
      { name: 'Plan with concierge' },
      { timeout: 5000 },
    );
    expect(conciergeLink).toHaveAttribute(
      'href',
      '/dashboard/messages?tab=matches&matchId=match-1',
    );
    const stakeLinks = await screen.findAllByRole(
      'link',
      { name: 'Open Date Stakes' },
      { timeout: 5000 },
    );
    expect(
      stakeLinks.some((link) => link.getAttribute('href') === '/dashboard/stakes?matchId=match-1'),
    ).toBe(true);
    expect(screen.queryByRole('button', { name: /Mark planning/i })).not.toBeInTheDocument();
  }, 15_000);

  it('adds a bounded chemistry note to why Verami paired the match', async () => {
    const chemistryRerank: dashboardApi.DashboardChemistryRerankSummary = {
      eligible: true,
      applied: true,
      state: 'applied',
      reason: 'applied',
      confidenceBucket: 'high',
      boostBand: 'small',
    };
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary(null, null, chemistryRerank));
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(
      buildMatchProfile(null, null, null, chemistryRerank),
    );

    render(
      <MemoryRouter initialEntries={['/dashboard/matches?matchId=match-1']}>
        <DashboardMatchesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Why Verami paired you')).toBeInTheDocument();
    expect(
      screen.getByText('Optional chemistry settings lightly fine-tuned this curated match.'),
    ).toBeInTheDocument();
  });

  it('lets a member confirm one concrete plan from the match detail view', async () => {
    render(
      <MemoryRouter initialEntries={['/dashboard/matches?matchId=match-1']}>
        <DashboardMatchesPage />
      </MemoryRouter>,
    );

    await userEvent.click(await screen.findByRole('button', { name: /Planning \(1\)/ }));
    expect(await screen.findByText('Open form')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open form' }));
    await userEvent.clear(screen.getByLabelText('Venue or area'));
    await userEvent.type(screen.getByLabelText('Venue or area'), 'Bishop Arts');
    await userEvent.clear(screen.getByLabelText('Time'));
    await userEvent.type(screen.getByLabelText('Time'), '2026-04-19T18:30');

    await userEvent.click(screen.getByRole('button', { name: 'Save confirmed plan' }));

    await waitFor(() => {
      expect(confirmDashboardMatchPlanMock).toHaveBeenCalledWith(
        'match-1',
        expect.objectContaining({
          activity: 'Coffee',
          venue: 'Bishop Arts',
        }),
      );
    });
    expect(await screen.findByText('Current plan')).toBeInTheDocument();
    expect(screen.getAllByText(/Bishop Arts/).length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Add calendar reminder' })).toHaveAttribute(
      'href',
      expect.stringContaining('calendar.google.com'),
    );
    expect(await screen.findByText('What we learned')).toBeInTheDocument();
    expect(screen.getByText('Private signal summary')).toBeInTheDocument();
    expect(screen.getByText('Pending private check-in')).toBeInTheDocument();
  });

  it('shows the concierge warm intro packet and logs the member view', async () => {
    const warmIntro = buildWarmIntro();
    const experiments = buildExperiments();
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary(warmIntro, experiments));
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(
      buildMatchProfile(null, warmIntro, experiments),
    );

    render(
      <MemoryRouter initialEntries={['/dashboard/matches?matchId=match-1']}>
        <DashboardMatchesPage />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText('This match already has enough signal to feel easy to start.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Introduction status')).toBeInTheDocument();
    expect(screen.getByText('Decide what you want with Ari')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Review intro' })).toHaveAttribute(
      'href',
      '/dashboard/messages?tab=matches&matchId=match-1',
    );
    expect(screen.getByText('Why this could work')).toBeInTheDocument();
    expect(screen.getByText('A good first topic')).toBeInTheDocument();
    expect(screen.getByText('What to do next')).toBeInTheDocument();
    expect(screen.getByText('Safety note')).toBeInTheDocument();
    expect(screen.getByText('Confidence-first framing')).toBeInTheDocument();
    expect(screen.getByText('Gentle reconnect framing')).toBeInTheDocument();
    expect(screen.getByText('Specific proposal framing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Interested' })).toBeInTheDocument();

    await waitFor(() => {
      expect(logDashboardWarmIntroViewedMock).toHaveBeenCalledWith('match-1');
    });
    await waitFor(() => {
      expect(logDashboardJourneyExperimentExposureMock).toHaveBeenCalledWith('match-1', {
        key: 'warm_intro_guidance_v1',
        surface: 'dashboard_matches_warm_intro',
      });
      expect(logDashboardJourneyExperimentExposureMock).toHaveBeenCalledWith('match-1', {
        key: 'conversation_reengagement_v1',
        surface: 'dashboard_matches_conversation_momentum',
      });
      expect(logDashboardJourneyExperimentExposureMock).toHaveBeenCalledWith('match-1', {
        key: 'proposal_assist_v1',
        surface: 'dashboard_matches_plan_readiness',
      });
    });

    await userEvent.click(screen.getByRole('button', { name: 'Interested' }));
    await waitFor(() => {
      expect(respondToDashboardWarmIntroMock).toHaveBeenCalledWith('match-1', 'interested');
    });
  });

  it('captures same-day review and a still-on signal from the match detail view', async () => {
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
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary());
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(buildMatchProfile(sameDayPlan));

    render(
      <MemoryRouter initialEntries={['/dashboard/matches?matchId=match-1']}>
        <DashboardMatchesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Same-day check-in is due with Ari')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'I reviewed the date-day check-in' }));
    await waitFor(() => {
      expect(logDashboardDateDayViewedMock).toHaveBeenCalledWith('match-1');
    });

    await userEvent.click(screen.getByRole('button', { name: /Still on/i }));
    await waitFor(() => {
      expect(signalDashboardMatchDateDayMock).toHaveBeenCalledWith('match-1', 'still_on');
    });
    expect(await screen.findByText('You confirmed the plan is still on')).toBeInTheDocument();
  });

  it('shows member-safe mutual next-step guidance after a past plan', async () => {
    const alignedPlan = buildPlan({
      startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
      isPast: true,
      viewerOutcomeResolution: {
        status: 'interested_in_second_date',
        viewedAt: new Date().toISOString(),
        intent: 'happened_and_interested',
        respondedAt: new Date().toISOString(),
        needsResponse: false,
        needsRecovery: false,
        needsSafetyFollowUp: false,
      },
      outcomeAlignment: buildOutcomeAlignment(),
    });
    fetchDashboardSummaryMock.mockResolvedValueOnce(buildSummary());
    fetchDashboardMatchProfileMock.mockResolvedValueOnce(buildMatchProfile(alignedPlan));

    render(
      <MemoryRouter initialEntries={['/dashboard/matches?matchId=match-1']}>
        <DashboardMatchesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Ari mutual next step')).toBeInTheDocument();
    expect(screen.getByText('There is not clear mutual momentum yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask concierge for help' })).toHaveAttribute(
      'href',
      expect.stringContaining('/dashboard/messages?tab=concierge'),
    );
    expect(screen.queryByText(/they passed/i)).not.toBeInTheDocument();
  });
});
