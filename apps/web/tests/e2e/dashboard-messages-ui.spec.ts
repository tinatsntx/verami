import { expect, test, type Page } from '@playwright/test';

import { mockAuthenticatedUser } from './helpers/auth';
import { CORS_HEADERS, apiPath, fulfillPreflight } from './helpers/route';

type PlanFixture = {
  id: string;
  status: string;
  activity: string | null;
  venue: string | null;
  startsAt: string | null;
  isPast: boolean;
  currentUserFeedback: {
    id: string;
    submittedAt: string;
    followUpInterest: 'yes' | 'maybe' | 'no';
    connection: number | null;
    logistics: number | null;
    feltSafe: number | null;
    notes: string | null;
  } | null;
} | null;

type WarmIntroFixture = {
  id: string;
  status: 'draft' | 'ready' | 'superseded' | 'archived';
  audience: 'member_a' | 'member_b' | 'both';
  headline: string;
  whyThisCouldWork: string[];
  conversationStarter: string;
  goodNextStep: string;
  safetyNote: string | null;
  updatedAt: string;
  viewerState: {
    lifecycleStatus:
      | 'intro_pending_view'
      | 'intro_response_needed'
      | 'intro_interested'
      | 'intro_need_help'
      | 'intro_not_now'
      | 'intro_pass'
      | 'intro_archived';
    viewedAt: string | null;
    responseIntent: 'interested' | 'need_help' | 'not_now' | 'pass' | null;
    respondedAt: string | null;
  };
  resolution: {
    status:
      | 'intro_pending_response'
      | 'intro_waiting_on_other_member'
      | 'intro_mutual_interest'
      | 'intro_help_requested'
      | 'opener_ready'
      | 'opener_sent_or_chat_started'
      | 'intro_passed'
      | 'intro_closed';
    waitingOn: 'viewer' | 'other_member' | 'none';
    otherMemberResponded: boolean;
    otherMemberViewedAt: string | null;
    otherMemberRespondedAt: string | null;
    mutualInterest: boolean;
    openerReady: boolean;
    openerSentOrChatStarted: boolean;
    viewerAskedForHelp: boolean;
    closedReason: 'archived' | 'not_now' | 'pass' | null;
    conversationStartedAt: string | null;
    lastMessageAt: string | null;
  };
} | null;

async function mockDashboardMessagesPage(
  page: Page,
  plan: PlanFixture,
  warmIntro: WarmIntroFixture = {
    id: 'warm-intro-1',
    status: 'ready',
    audience: 'both',
    headline: 'Ari is already warm enough for one easy first move.',
    whyThisCouldWork: [
      'Both members are already replying in a low-pressure, consistent way.',
      'Their profile overlap points toward simple in-person plans.',
    ],
    conversationStarter: 'Ask what a simple first date looks like for them this week.',
    goodNextStep: 'Keep it to one easy reply and one public plan idea.',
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
  },
) {
  const now = new Date().toISOString();
  const context = page.context();
  let warmIntroViewedCount = 0;
  let warmIntroResponseCount = 0;

  await mockAuthenticatedUser(page, {
    userId: 'dashboard-user-1',
    email: 'dashboard-user@example.com',
    backendToken: 'dashboard-token',
    seedLaunchGate: true,
  });

  await context.route(apiPath('/me(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        user: {
          id: 'dashboard-user-1',
          email: 'dashboard-user@example.com',
          emailVerifiedAt: now,
          intakeComplete: true,
          phone: '+12125550101',
          phoneVerifiedAt: now,
          state: 'ACTIVE',
          role: 'USER',
          createdAt: now,
          updatedAt: now,
        },
        profile: null,
        intake: {
          id: 'intake-1',
          status: 'SUBMITTED',
          updatedAt: now,
        },
        features: {
          canAccessIntake: true,
          canUseMessaging: true,
          canSeeDiscovery: true,
          profileStatus: 'ACTIVE',
        },
        nextStep: 'READY_TO_USE',
      }),
    });
  });

  await context.route(apiPath('/v1/me/dashboard(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        user: { id: 'dashboard-user-1', name: 'Tina', email: 'dashboard-user@example.com' },
        launchGate: { mode: 'IN_PILOT', checkedAt: now },
        intake: { status: 'submitted', lastUpdatedAt: now },
        nextBestActions: [],
        profileReadinessPercent: 92,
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
            relationshipIntent: 'long term',
            ageRange: { min: 30, max: 45 },
            distanceKm: 25,
            values: ['Playfulness', 'Adventure'],
            interests: ['Live music', 'Weekend trips'],
            dealbreakers: ['Non-communicator'],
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
          status: 'active',
          tier: 'MEMBER',
          membershipSource: 'PAYPAL',
          membershipActiveUntil: null,
          paypalSubscriptionId: 'sub_123',
        },
        dateStakes: { pendingCount: 0, activeCount: 0 },
        counts: { unreadMessages: 0, newMatches: 1 },
        messages: {
          concierge: {
            threadId: 'concierge-thread',
            lastMessage: { role: 'assistant', text: 'How can I help?', createdAt: now },
          },
          matches: [
            {
              matchId: 'match-1',
              partnerId: 'partner-1',
              partnerName: 'Ari',
              status: 'chat_open',
              createdAt: now,
              unread: false,
              plan,
              warmIntro,
              lastMessage: { id: 'm1', text: 'Great to meet you!', createdAt: now },
            },
          ],
        },
        operatingMetrics: {
          personal: {
            userId: 'dashboard-user-1',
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
      }),
    });
  });

  await context.route(apiPath('/v1/concierge/thread(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        thread: { id: 'concierge-thread', messages: [] },
      }),
    });
  });

  await context.route(apiPath('/v1/matches/chat/messages(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        chat: {
          matchId: 'match-1',
          youConfirmed: true,
          themConfirmed: true,
          canChat: true,
          chatOpenedAt: now,
          lastMessage: null,
        },
        messages: [
          {
            id: 'incoming-1',
            senderId: 'partner-1',
            body: 'Great to meet you here.',
            createdAt: now,
            isYou: false,
          },
          {
            id: 'outgoing-1',
            senderId: 'dashboard-user-1',
            body: 'Likewise. Would you like to chat this week?',
            createdAt: now,
            isYou: true,
          },
        ],
      }),
    });
  });

  await context.route(apiPath('/v1/me/matches/match-1/profile(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        profile: {
          matchId: 'match-1',
          partnerId: 'partner-1',
          status: 'chat_open',
          displayName: 'Ari',
          age: 34,
          city: 'Dallas',
          state: 'TX',
          bio: 'Music and travel.',
          photos: [],
          verification: { phoneVerified: true, selfieVerified: true },
          plan,
          warmIntro,
          snapshotSummary: {
            relationshipIntent: 'long term',
            ageRange: { min: 30, max: 42 },
            distanceKm: 25,
            values: ['Playfulness', 'Adventure'],
            interests: ['Live music', 'Coffee'],
            dealbreakers: ['Non-communicator'],
            politicsConsent: false,
            politics: null,
          },
        },
      }),
    });
  });

  await context.route(apiPath('/v1/me/matches/match-1/warm-intro-viewed(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    warmIntroViewedCount += 1;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        warmIntro,
      }),
    });
  });

  await context.route(apiPath('/v1/me/matches/match-1/warm-intro-response(?:\\?.*)?'), async (route) => {
    if (fulfillPreflight(route)) return;
    warmIntroResponseCount += 1;
    const postData = route.request().postDataJSON() as { intent?: string };
    const intent = postData?.intent ?? 'need_help';
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        warmIntro: warmIntro
          ? {
              ...warmIntro,
              viewerState: {
                lifecycleStatus:
                  intent === 'interested'
                    ? 'intro_interested'
                    : intent === 'need_help'
                      ? 'intro_need_help'
                      : intent === 'not_now'
                        ? 'intro_not_now'
                        : 'intro_pass',
                viewedAt: warmIntro.viewerState.viewedAt ?? now,
                responseIntent: intent,
                respondedAt: now,
              },
              resolution: {
                ...warmIntro.resolution,
                status: intent === 'need_help' ? 'intro_help_requested' : warmIntro.resolution.status,
                waitingOn: intent === 'need_help' ? 'none' : warmIntro.resolution.waitingOn,
                viewerAskedForHelp: intent === 'need_help',
              },
            }
          : null,
      }),
    });
  });

  return {
    getWarmIntroViewedCount: () => warmIntroViewedCount,
    getWarmIntroResponseCount: () => warmIntroResponseCount,
  };
}

test.describe('dashboard messages UI', () => {
  test('renders constrained outgoing bubbles and visible composer', async ({ page }) => {
    const dashboardMessages = await mockDashboardMessagesPage(page, null);

    await page.goto('/dashboard/messages?tab=matches&matchId=match-1');

    await expect(page.getByTestId('messages-composer')).toBeVisible();
    await expect(page.getByTestId('messages-thread-scroll')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What happens next' })).toBeVisible();
    await expect(page.getByText('This match is ready for a concrete next step')).toBeVisible();
    await expect(page.getByText('Plan readiness')).toBeVisible();
    await expect(page.getByText('Keep warming this up before you lock the next step')).toBeVisible();
    await expect(page.getByText('Plan loop')).toBeVisible();
    await expect(page.getByText('Introduction status')).toBeVisible();
    await expect(page.getByText('Decide what you want with Ari')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Review intro' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open form' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Move chat into a plan' })).toBeVisible();
    await expect(
      page
        .locator('a[href="/dashboard/stakes?matchId=match-1"]', { hasText: 'Open Date Stakes' })
        .first(),
    ).toBeVisible();
    await expect(page.getByText('Curated guidance')).toBeVisible();
    await expect(page.getByText('A good first topic')).toBeVisible();
    await expect(page.getByText('What to do next')).toBeVisible();
    await expect(page.getByText('Safety note')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Help me open' })).toBeVisible();
    await expect
      .poll(() => dashboardMessages.getWarmIntroViewedCount())
      .toBe(1);

    const outgoing = page.getByTestId('message-bubble-outgoing').first();
    await expect(outgoing).toBeVisible();
    const sizing = await outgoing.evaluate((node) => {
      const bubbleWidth = node.getBoundingClientRect().width;
      const thread = node.closest("[data-testid='messages-thread-scroll']") as HTMLElement | null;
      const threadWidth = thread ? thread.getBoundingClientRect().width : 0;
      return { bubbleWidth, threadWidth };
    });
    expect(sizing.threadWidth).toBeGreaterThan(0);
    expect(sizing.bubbleWidth).toBeLessThan(sizing.threadWidth * 0.9);

    await page.getByRole('button', { name: 'Help me open' }).click();
    await expect
      .poll(() => dashboardMessages.getWarmIntroResponseCount())
      .toBe(1);
    await expect(page.getByRole('heading', { name: 'Verami Concierge' })).toBeVisible();
    await expect(page.getByLabel('Mode')).toHaveValue('comms');
    await expect(
      page.getByRole('textbox', {
        name: 'Ask Verami Concierge for coaching, comms, or planning help…',
      }),
    ).toHaveValue(
      'Help me open with Ari. Keep it low-pressure, honest, and grounded in the warm intro guidance.',
    );
  });

  test('shows personal reminder helpers for an upcoming confirmed plan', async ({ page }) => {
    await mockDashboardMessagesPage(page, {
      id: 'plan-1',
      status: 'confirmed',
      activity: 'Coffee',
      venue: 'Bishop Arts',
      startsAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
      isPast: false,
      currentUserFeedback: null,
    });

    await page.goto('/dashboard/messages?tab=matches&matchId=match-1');

    await expect(page.getByText('Plan utilities')).toBeVisible();
    await expect(page.getByText('What we learned')).toBeVisible();
    await expect(page.getByText('Pending private check-in')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Add calendar reminder' })).toHaveAttribute(
      'href',
      /calendar\.google\.com/,
    );
    await expect(page.getByRole('link', { name: 'Download .ics' })).toHaveAttribute(
      'download',
      'verami-plan-ari.ics',
    );
    await expect(page.getByText('Calendar helpers create a personal reminder only.')).toBeVisible();
  });

  test('shows a private post-plan check-in without claiming the date happened', async ({
    page,
  }) => {
    await mockDashboardMessagesPage(page, {
      id: 'plan-1',
      status: 'confirmed',
      activity: 'Coffee',
      venue: 'Bishop Arts',
      startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
      isPast: true,
      currentUserFeedback: null,
    });

    await page.goto('/dashboard/messages?tab=matches&matchId=match-1');

    await expect(page.getByText('Private check-in', { exact: true })).toBeVisible();
    await expect(page.getByText('What we learned')).toBeVisible();
    await expect(page.getByText('Conversation resumed')).toBeVisible();
    await expect(page.getByText('This prompt does not assume the date happened.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remind me later' })).toBeVisible();
  });
});
