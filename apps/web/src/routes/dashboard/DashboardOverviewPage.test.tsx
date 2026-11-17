import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as dashboardApi from '../../api/dashboard';
import type { DashboardSummary } from '../../api/dashboard';
import { DashboardOverviewPage } from './DashboardOverviewPage';

describe('DashboardOverviewPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(dashboardApi, 'logDashboardJourneyExperimentExposure').mockResolvedValue({ ok: true });
  });

  it('renders account hub summary cards', async () => {
    vi.spyOn(dashboardApi, 'fetchDashboardSummary').mockResolvedValue({
      ok: true,
      user: { id: 'user-1', name: 'Taylor', email: 'taylor@example.com' },
      launchGate: { mode: 'IN_PILOT', checkedAt: '2026-02-18T00:00:00.000Z' },
      intake: { status: 'submitted', lastUpdatedAt: '2026-02-18T00:00:00.000Z' },
      nextBestActions: [
        {
          key: 'reply_to_match',
          category: 'matching',
          title: 'Reply to Alex',
          detail: 'A conversation is waiting on you.',
          ctaLabel: 'Open messages',
          ctaPath: '/dashboard/messages',
          conciergeMode: 'comms',
          conciergePrompt: 'Help me reply to Alex.',
          priority: 5,
        },
      ],
      profileReadinessPercent: 76,
      relationshipProfile: {
        band: 'GROWING',
        overallScore: 72,
        trustScore: 68,
        outcomeScore: 54,
        explicitSignals: {
          relationshipIntent: 'long_term',
          valuesCount: 1,
          interestsCount: 1,
          dealbreakerCount: 1,
          politicsConsent: false,
        },
        verification: {
          phoneVerified: true,
          selfieApproved: true,
          faceCheckPassed: false,
        },
        chemistry: {
          status: 'pending',
          hasInsights: false,
          tagCount: 0,
        },
        rcfa: {
          status: 'NOT_STARTED',
          interpretability: null,
          dataQualityScore: null,
          highlights: [],
        },
        behavior: {
          activeDays30: 5,
          chatsOpened30: 2,
          messagesSent30: 6,
          successfulDates90: 1,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 54,
        },
        summaryBullets: ['Intent is set to long term.'],
      },
      profile: {
        snapshotSummary: {
          relationshipIntent: 'long_term',
          ageRange: { min: 28, max: 37 },
          distanceKm: 20,
          values: ['kindness'],
          interests: ['hiking'],
          dealbreakers: ['smoking'],
          politicsConsent: false,
          politics: null,
        },
        photos: [],
        photoCount: 0,
        photoLimit: 9,
      },
      verification: {
        phoneVerified: true,
        phoneVerifiedAt: '2026-02-18T00:00:00.000Z',
        selfieStatus: 'approved',
        selfieReviewReason: null,
      },
      membership: {
        status: 'active_paid',
        tier: 'MEMBER',
        membershipSource: 'PAYPAL',
        membershipActiveUntil: '2026-03-01T00:00:00.000Z',
        paypalSubscriptionId: 'I-subscription',
      },
      dateStakes: { pendingCount: 1, activeCount: 2 },
      counts: { unreadMessages: 1, newMatches: 2 },
      messages: {
        concierge: {
          threadId: 'thread-1',
          lastMessage: {
            role: 'assistant',
            text: 'Try a direct follow-up.',
            createdAt: '2026-02-18T00:00:00.000Z',
          },
        },
        matches: [
          {
            matchId: 'match-1',
            partnerId: 'user-2',
            partnerName: 'Alex',
            status: 'chat_open',
            createdAt: '2026-02-17T00:00:00.000Z',
            closesAt: '2026-02-21T00:00:00.000Z',
            introWindowClosed: false,
            unread: true,
            messageCount: 4,
            viewerMessageCount: 2,
            otherMemberMessageCount: 2,
            lastMessage: {
              id: 'msg-1',
              text: 'Want to meet this week?',
              createdAt: '2026-02-18T00:00:00.000Z',
            },
            plan: {
              id: 'plan-1',
              status: 'confirmed',
              activity: 'Coffee',
              venue: 'Oak Cliff',
              startsAt: '2026-02-19T00:00:00.000Z',
              updatedAt: '2026-02-18T06:00:00.000Z',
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
              viewerOutcomeResolution: null,
              viewerNextStep: null,
              nextStepAlignment: null,
            },
          },
        ],
      },
      operatingMetrics: {
        personal: {
          userId: 'user-1',
          activeDays30: 5,
          chatsOpened30: 2,
          messagesSent30: 6,
          successfulDates90: 1,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 54,
        },
        system: {
          windowDays: 28,
          verifiedActiveUsers: 42,
          chatsOpened: 30,
          matchesWithFirstMessage: 24,
          successfulDates: 12,
          positiveFeedbackCount: 8,
          hardNoFeedbackCount: 2,
          successfulDatesPer100VerifiedActiveUsers: 28.57,
        },
      },
      matchDrop: {
        generatedAt: '2026-02-18T00:00:00.000Z',
        nextDropAt: '2026-02-19T00:00:00.000Z',
        tier: 'MEMBER',
      },
    });

    render(
      <MemoryRouter>
        <DashboardOverviewPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Your Verami Hub')).toBeInTheDocument();
    expect(screen.getByText('Member journey')).toBeInTheDocument();
    expect(screen.getByText('My next step')).toBeInTheDocument();
    expect(screen.getByText("Today's Focus")).toBeInTheDocument();
    expect(screen.getByText('Plan loop')).toBeInTheDocument();
    expect(screen.getByText('Alex date-day loop')).toBeInTheDocument();
    expect(screen.getByText('Private signal summary')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Open messages' }).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Reply to Alex').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Draft with concierge' })).toHaveAttribute(
      'href',
      '/dashboard/messages?tab=concierge&conciergeMode=comms&conciergePrefill=Help%20me%20reply%20to%20Alex.',
    );
    expect(screen.getByText('Profile readiness')).toBeInTheDocument();
    expect(screen.getByText('Relationship profile')).toBeInTheDocument();
    expect(screen.getByText('Membership & Date Stakes')).toBeInTheDocument();
  });

  it('shows the private outcome-resolution card when a past plan needs a next-step answer', async () => {
    const now = new Date().toISOString();
    vi.spyOn(dashboardApi, 'fetchDashboardSummary').mockResolvedValue({
      ok: true,
      user: { id: 'user-1', name: 'Taylor', email: 'taylor@example.com' },
      launchGate: { mode: 'IN_PILOT', checkedAt: now },
      intake: { status: 'submitted', lastUpdatedAt: now },
      nextBestActions: [],
      profileReadinessPercent: 76,
      relationshipProfile: {
        band: 'GROWING',
        overallScore: 72,
        trustScore: 68,
        outcomeScore: 54,
        explicitSignals: {
          relationshipIntent: 'long_term',
          valuesCount: 1,
          interestsCount: 1,
          dealbreakerCount: 1,
          politicsConsent: false,
        },
        verification: {
          phoneVerified: true,
          selfieApproved: true,
          faceCheckPassed: false,
        },
        chemistry: {
          status: 'pending',
          hasInsights: false,
          tagCount: 0,
        },
        rcfa: {
          status: 'NOT_STARTED',
          interpretability: null,
          dataQualityScore: null,
          highlights: [],
        },
        behavior: {
          activeDays30: 5,
          chatsOpened30: 2,
          messagesSent30: 6,
          successfulDates90: 1,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 54,
        },
        summaryBullets: ['Intent is set to long term.'],
      },
      profile: {
        snapshotSummary: {
          relationshipIntent: 'long_term',
          ageRange: { min: 28, max: 37 },
          distanceKm: 20,
          values: ['kindness'],
          interests: ['hiking'],
          dealbreakers: ['smoking'],
          politicsConsent: false,
          politics: null,
        },
        photos: [],
        photoCount: 0,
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
        membershipActiveUntil: '2026-03-01T00:00:00.000Z',
        paypalSubscriptionId: 'I-subscription',
      },
      dateStakes: { pendingCount: 0, activeCount: 0 },
      counts: { unreadMessages: 0, newMatches: 1 },
      messages: {
        concierge: null,
        matches: [
          {
            matchId: 'match-1',
            partnerId: 'user-2',
            partnerName: 'Alex',
            status: 'chat_open',
            createdAt: now,
            closesAt: null,
            introWindowClosed: false,
            unread: false,
            messageCount: 4,
            viewerMessageCount: 2,
            otherMemberMessageCount: 2,
            warmIntro: null,
            lastMessage: {
              id: 'msg-1',
              text: 'Thanks again for meeting.',
              createdAt: now,
            },
            plan: {
              id: 'plan-1',
              status: 'confirmed',
              activity: 'Coffee',
              venue: 'Oak Cliff',
              startsAt: '2026-02-18T00:00:00.000Z',
              updatedAt: now,
              isPast: true,
              currentUserFeedback: null,
              viewerResponse: null,
              viewerDayOf: {
                status: 'post_plan_reflection_ready',
                viewedAt: now,
                kind: 'still_on',
                signaledAt: now,
                needsCheckIn: false,
                needsRecovery: false,
              },
              viewerOutcomeResolution: {
                status: 'interested_in_second_date',
                viewedAt: now,
                intent: 'happened_and_interested',
                respondedAt: now,
                needsResponse: false,
                needsRecovery: false,
                needsSafetyFollowUp: false,
              },
              outcomeAlignment: {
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
              },
              viewerNextStep: {
                viewedAt: now,
                intent: 'i_want_more_chat_first',
                respondedAt: now,
                needsReview: false,
                canRespond: true,
                wantsSecondDateHelp: false,
                wantsMoreChatFirst: true,
                wantsToPause: false,
                wantsClosureHelp: false,
                wantsConciergeHelp: false,
              },
              nextStepAlignment: {
                status: 'keep_it_light_for_now',
                title: 'Keep this light for now',
                summary:
                  'The shared post-date picture is not strong enough for a more committed push. A slower, lighter follow-up is more truthful than forcing clarity.',
                recommendedAction:
                  'Save that you want more chat first, or ask concierge for a gentle bridge message that keeps pressure low.',
                showSafetyReminder: false,
              },
            },
          },
        ],
      },
      operatingMetrics: {
        personal: {
          userId: 'user-1',
          activeDays30: 5,
          chatsOpened30: 2,
          messagesSent30: 6,
          successfulDates90: 1,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 54,
        },
        system: {
          windowDays: 28,
          verifiedActiveUsers: 42,
          chatsOpened: 30,
          matchesWithFirstMessage: 24,
          successfulDates: 12,
          positiveFeedbackCount: 8,
          hardNoFeedbackCount: 2,
          successfulDatesPer100VerifiedActiveUsers: 28.57,
        },
      },
      matchDrop: null,
    });

    render(
      <MemoryRouter>
        <DashboardOverviewPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Alex outcome resolution')).toBeInTheDocument();
    expect(screen.getByText('You saved that you are open to another date')).toBeInTheDocument();
    expect(screen.getByText('Alex mutual next step')).toBeInTheDocument();
    expect(screen.getByText('There is not clear mutual momentum yet')).toBeInTheDocument();
    expect(screen.getByText('Alex next-step guidance')).toBeInTheDocument();
    expect(screen.getByText('Keep this light for now')).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: 'Ask concierge for help' })
        .some((link) => link.getAttribute('href')?.includes('/dashboard/messages?tab=concierge')),
    ).toBe(true);
    expect(screen.queryByText(/they passed/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Private to you. Verami does not notify the other member, and this does not create a mutual second-date decision by itself.',
      ),
    ).toBeInTheDocument();
  });

  it('shows the warm intro card when a curated packet exists', async () => {
    const now = new Date().toISOString();
    vi.spyOn(dashboardApi, 'fetchDashboardSummary').mockResolvedValue({
      ok: true,
      user: { id: 'user-1', name: 'Taylor', email: 'taylor@example.com' },
      launchGate: { mode: 'IN_PILOT', checkedAt: now },
      intake: { status: 'submitted', lastUpdatedAt: now },
      nextBestActions: [],
      profileReadinessPercent: 76,
      relationshipProfile: {
        band: 'GROWING',
        overallScore: 72,
        trustScore: 68,
        outcomeScore: 54,
        explicitSignals: {
          relationshipIntent: 'long_term',
          valuesCount: 1,
          interestsCount: 1,
          dealbreakerCount: 1,
          politicsConsent: false,
        },
        verification: {
          phoneVerified: true,
          selfieApproved: true,
          faceCheckPassed: false,
        },
        chemistry: {
          status: 'pending',
          hasInsights: false,
          tagCount: 0,
        },
        rcfa: {
          status: 'NOT_STARTED',
          interpretability: null,
          dataQualityScore: null,
          highlights: [],
        },
        behavior: {
          activeDays30: 5,
          chatsOpened30: 2,
          messagesSent30: 6,
          successfulDates90: 1,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 54,
        },
        summaryBullets: ['Intent is set to long term.'],
      },
      profile: {
        snapshotSummary: {
          relationshipIntent: 'long_term',
          ageRange: { min: 28, max: 37 },
          distanceKm: 20,
          values: ['kindness'],
          interests: ['hiking'],
          dealbreakers: ['smoking'],
          politicsConsent: false,
          politics: null,
        },
        photos: [],
        photoCount: 0,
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
        membershipActiveUntil: '2026-03-01T00:00:00.000Z',
        paypalSubscriptionId: 'I-subscription',
      },
      dateStakes: { pendingCount: 1, activeCount: 0 },
      counts: { unreadMessages: 1, newMatches: 2 },
      messages: {
        concierge: null,
        matches: [
          {
            matchId: 'match-1',
            partnerId: 'user-2',
            partnerName: 'Alex',
            status: 'chat_open',
            createdAt: now,
            closesAt: null,
            introWindowClosed: false,
            unread: false,
            messageCount: 4,
            viewerMessageCount: 2,
            otherMemberMessageCount: 2,
            warmIntro: {
              id: 'warm-intro-1',
              status: 'ready',
              audience: 'both',
              headline: 'Alex is already warm enough for a simple first move.',
              whyThisCouldWork: ['Both members already exchanged a live message.'],
              conversationStarter: 'Ask what a low-pressure first date looks like this week.',
              goodNextStep: 'Keep it to one easy reply and one public plan idea.',
              safetyNote: 'Keep the first plan public until details feel clear.',
              updatedAt: now,
              viewerState: {
                lifecycleStatus: 'intro_need_help',
                viewedAt: now,
                responseIntent: 'need_help',
                respondedAt: now,
              },
              resolution: {
                status: 'intro_help_requested',
                waitingOn: 'none',
                otherMemberResponded: false,
                otherMemberViewedAt: null,
                otherMemberRespondedAt: null,
                mutualInterest: false,
                openerReady: false,
                openerSentOrChatStarted: false,
                viewerAskedForHelp: true,
                closedReason: null,
                conversationStartedAt: null,
                lastMessageAt: null,
              },
            },
            experiments: {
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
            },
            lastMessage: {
              id: 'msg-1',
              text: 'Want to meet this week?',
              createdAt: now,
            },
            plan: null,
          },
        ],
      },
      operatingMetrics: {
        personal: {
          userId: 'user-1',
          activeDays30: 5,
          chatsOpened30: 2,
          messagesSent30: 6,
          successfulDates90: 1,
          noShowOrFailedDates90: 0,
          reportsAgainst90: 0,
          outcomeScore: 54,
        },
        system: {
          windowDays: 28,
          verifiedActiveUsers: 42,
          chatsOpened: 30,
          matchesWithFirstMessage: 24,
          successfulDates: 12,
          positiveFeedbackCount: 8,
          hardNoFeedbackCount: 2,
          successfulDatesPer100VerifiedActiveUsers: 28.57,
        },
      },
      matchDrop: null,
    });

    render(
      <MemoryRouter>
        <DashboardOverviewPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Introduction status')).toBeInTheDocument();
    expect(screen.getByText('Alex proposal assist')).toBeInTheDocument();
    expect(screen.getByText('This looks ready for a low-pressure next step')).toBeInTheDocument();
    expect(screen.getByText('Opening help is queued for Alex')).toBeInTheDocument();
    expect(screen.getByText('Gentle reconnect framing')).toBeInTheDocument();
    expect(screen.getByText('Specific proposal framing')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ask concierge for an opener' })).toHaveAttribute(
      'href',
      '/dashboard/messages?tab=concierge&conciergeMode=comms&conciergePrefill=Help%20me%20open%20with%20Alex.%20Keep%20it%20low-pressure%2C%20honest%2C%20and%20grounded%20in%20the%20warm%20intro%20guidance.',
    );
    expect(screen.getByRole('link', { name: 'Report or block tools' })).toHaveAttribute(
      'href',
      '/dashboard/messages?tab=matches&matchId=match-1',
    );
    await waitFor(() => {
      expect(dashboardApi.logDashboardJourneyExperimentExposure).toHaveBeenCalledWith('match-1', {
        key: 'warm_intro_guidance_v1',
        surface: 'dashboard_overview_warm_intro',
      });
      expect(dashboardApi.logDashboardJourneyExperimentExposure).toHaveBeenCalledWith('match-1', {
        key: 'conversation_reengagement_v1',
        surface: 'dashboard_overview_conversation_momentum',
      });
      expect(dashboardApi.logDashboardJourneyExperimentExposure).toHaveBeenCalledWith('match-1', {
        key: 'proposal_assist_v1',
        surface: 'dashboard_overview_plan_readiness',
      });
    });
  });
});

function buildRelationshipSummary(
  interpretability: DashboardSummary['relationshipProfile']['rcfa']['interpretability'],
): DashboardSummary {
  const now = '2026-02-18T00:00:00.000Z';
  return {
    ok: true,
    user: { id: 'user-1', name: 'Taylor', email: 'taylor@example.com' },
    launchGate: { mode: 'IN_PILOT', checkedAt: now },
    intake: { status: 'submitted', lastUpdatedAt: now },
    nextBestActions: [],
    profileReadinessPercent: 76,
    relationshipProfile: {
      band: 'GROWING',
      overallScore: 72,
      trustScore: 68,
      outcomeScore: 54,
      explicitSignals: {
        relationshipIntent: 'long_term',
        valuesCount: 1,
        interestsCount: 1,
        dealbreakerCount: 1,
        politicsConsent: false,
      },
      verification: {
        phoneVerified: true,
        selfieApproved: true,
        faceCheckPassed: false,
      },
      chemistry: {
        status: 'pending',
        hasInsights: false,
        tagCount: 0,
      },
      rcfa: {
        status: interpretability ? 'COMPLETED' : 'NOT_STARTED',
        interpretability,
        dataQualityScore: null,
        highlights: [],
      },
      behavior: {
        activeDays30: 5,
        chatsOpened30: 2,
        messagesSent30: 6,
        successfulDates90: 1,
        noShowOrFailedDates90: 0,
        reportsAgainst90: 0,
        outcomeScore: 54,
      },
      summaryBullets: ['Intent is set to long term.'],
    },
    profile: {
      snapshotSummary: {
        relationshipIntent: 'long_term',
        ageRange: { min: 28, max: 37 },
        distanceKm: 20,
        values: ['kindness'],
        interests: ['hiking'],
        dealbreakers: ['smoking'],
        politicsConsent: false,
        politics: null,
      },
      photos: [],
      photoCount: 0,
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
      membershipActiveUntil: '2026-03-01T00:00:00.000Z',
      paypalSubscriptionId: 'I-subscription',
    },
    dateStakes: { pendingCount: 0, activeCount: 0 },
    counts: { unreadMessages: 0, newMatches: 0 },
    messages: { concierge: null, matches: [] },
    operatingMetrics: {
      personal: {
        userId: 'user-1',
        activeDays30: 5,
        chatsOpened30: 2,
        messagesSent30: 6,
        successfulDates90: 1,
        noShowOrFailedDates90: 0,
        reportsAgainst90: 0,
        outcomeScore: 54,
      },
      system: {
        windowDays: 28,
        verifiedActiveUsers: 42,
        chatsOpened: 30,
        matchesWithFirstMessage: 24,
        successfulDates: 12,
        positiveFeedbackCount: 8,
        hardNoFeedbackCount: 2,
        successfulDatesPer100VerifiedActiveUsers: 28.57,
      },
    },
    matchDrop: null,
  };
}

describe('DashboardOverviewPage relationship profile', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(dashboardApi, 'logDashboardJourneyExperimentExposure').mockResolvedValue({ ok: true });
  });

  it.each([
    ['INTERPRETABLE', 'Relationship questionnaire complete'],
    [
      'CAUTION',
      'Relationship questionnaire complete. A quick re-check could sharpen your matches',
    ],
    [
      'NOT_INTERPRETABLE',
      'Relationship questionnaire needs a fresh pass before it can shape your matches',
    ],
    [null, 'Relationship questionnaire not finished yet'],
  ] as const)('shows member-friendly questionnaire copy for %s', async (interpretability, copy) => {
    vi.spyOn(dashboardApi, 'fetchDashboardSummary').mockResolvedValue(
      buildRelationshipSummary(interpretability),
    );

    render(
      <MemoryRouter>
        <DashboardOverviewPage />
      </MemoryRouter>,
    );

    const heading = await screen.findByRole('heading', { name: 'Relationship profile' });
    const section = heading.closest('section');
    expect(section).not.toBeNull();
    const scoped = within(section as HTMLElement);

    expect(scoped.getByText(copy)).toBeInTheDocument();
    expect(scoped.getByText('Growing')).toBeInTheDocument();
    expect(scoped.getByText('Trust')).toBeInTheDocument();
    expect(scoped.getByText('Momentum')).toBeInTheDocument();

    const text = section?.textContent ?? '';
    expect(text).not.toMatch(/Score/);
    expect(text).not.toMatch(/NOT_INTERPRETABLE/);
    expect(text).not.toMatch(/CAUTION/);
    expect(text).not.toMatch(/RCFA/);
    expect(text).not.toMatch(/north-star/i);
  });
});
