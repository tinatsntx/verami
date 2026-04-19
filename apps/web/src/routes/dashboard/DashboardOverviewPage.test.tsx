import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import * as dashboardApi from '../../api/dashboard';
import { DashboardOverviewPage } from './DashboardOverviewPage';

describe('DashboardOverviewPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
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
              isPast: false,
              currentUserFeedback: null,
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

  it('shows the warm intro card when a curated packet exists', async () => {
    const logWarmIntroViewedMock = vi
      .spyOn(dashboardApi, 'logDashboardWarmIntroViewed')
      .mockResolvedValue({
        ok: true,
        warmIntro: {
          id: 'warm-intro-1',
          status: 'ready',
          audience: 'both',
          headline: 'Alex is already warm enough for a simple first move.',
          whyThisCouldWork: ['Both members already exchanged a live message.'],
          conversationStarter: 'Ask what a low-pressure first date looks like this week.',
          goodNextStep: 'Keep it to one easy reply and one public plan idea.',
          safetyNote: 'Keep the first plan public until details feel clear.',
          updatedAt: '2026-02-18T00:00:00.000Z',
          viewerState: {
            lifecycleStatus: 'intro_response_needed',
            viewedAt: '2026-02-18T00:01:00.000Z',
            responseIntent: null,
            respondedAt: null,
          },
        },
      });
    vi.spyOn(dashboardApi, 'respondToDashboardWarmIntro').mockResolvedValue({
      ok: true,
      warmIntro: {
        id: 'warm-intro-1',
        status: 'ready',
        audience: 'both',
        headline: 'Alex is already warm enough for a simple first move.',
        whyThisCouldWork: ['Both members already exchanged a live message.'],
        conversationStarter: 'Ask what a low-pressure first date looks like this week.',
        goodNextStep: 'Keep it to one easy reply and one public plan idea.',
        safetyNote: 'Keep the first plan public until details feel clear.',
        updatedAt: '2026-02-18T00:00:00.000Z',
        viewerState: {
          lifecycleStatus: 'intro_interested',
          viewedAt: '2026-02-18T00:01:00.000Z',
          responseIntent: 'interested',
          respondedAt: '2026-02-18T00:02:00.000Z',
        },
      },
    });

    vi.spyOn(dashboardApi, 'fetchDashboardSummary').mockResolvedValue({
      ok: true,
      user: { id: 'user-1', name: 'Taylor', email: 'taylor@example.com' },
      launchGate: { mode: 'IN_PILOT', checkedAt: '2026-02-18T00:00:00.000Z' },
      intake: { status: 'submitted', lastUpdatedAt: '2026-02-18T00:00:00.000Z' },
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
            createdAt: '2026-02-17T00:00:00.000Z',
            closesAt: '2026-02-21T00:00:00.000Z',
            introWindowClosed: false,
            unread: false,
            warmIntro: {
              id: 'warm-intro-1',
              status: 'ready',
              audience: 'both',
              headline: 'Alex is already warm enough for a simple first move.',
              whyThisCouldWork: ['Both members already exchanged a live message.'],
              conversationStarter: 'Ask what a low-pressure first date looks like this week.',
              goodNextStep: 'Keep it to one easy reply and one public plan idea.',
              safetyNote: 'Keep the first plan public until details feel clear.',
              updatedAt: '2026-02-18T00:00:00.000Z',
              viewerState: {
                lifecycleStatus: 'intro_response_needed',
                viewedAt: '2026-02-18T00:01:00.000Z',
                responseIntent: null,
                respondedAt: null,
              },
            },
            lastMessage: {
              id: 'msg-1',
              text: 'Want to meet this week?',
              createdAt: '2026-02-18T00:00:00.000Z',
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

    expect(await screen.findByText('Alex is already warm enough for a simple first move.')).toBeInTheDocument();
    expect(screen.getByText('Curated guidance')).toBeInTheDocument();
    expect(screen.getByText('A good first topic')).toBeInTheDocument();
    expect(screen.getByText('What to do next')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Interested' })).toBeInTheDocument();
    await waitFor(() => {
      expect(logWarmIntroViewedMock).toHaveBeenCalledWith('match-1');
    });
  });
});
