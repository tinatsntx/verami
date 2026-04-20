import { expect, test, type Page } from '@playwright/test';

import { mockAuthenticatedUser } from './helpers/auth';
import { CORS_HEADERS, apiPath, fulfillPreflight } from './helpers/route';

type PlanFixture = {
  id: string;
  status: string;
  activity: string | null;
  venue: string | null;
  startsAt: string | null;
  updatedAt: string;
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
  viewerResponse: {
    status:
      | 'no_plan_response_needed'
      | 'awaiting_my_plan_response'
      | 'plan_response_ready'
      | 'needs_new_time'
      | 'not_ready_to_confirm'
      | 'reconfirming_plan'
      | 'plan_confirmed'
      | 'follow_up_after_plan'
      | 'conversation_closed';
    viewedAt: string | null;
    intent:
      | 'confirm_interest'
      | 'need_different_time'
      | 'need_more_chat_first'
      | 'not_interested_in_this_plan'
      | 'ask_concierge_for_help'
      | null;
    respondedAt: string | null;
    needsResponse: boolean;
    needsRecovery: boolean;
  } | null;
  viewerDayOf: {
    status:
      | 'plan_upcoming'
      | 'day_of_check_in_needed'
      | 'all_set_for_plan'
      | 'running_late_or_change_requested'
      | 'needs_day_of_help'
      | 'possible_no_show_help_available'
      | 'post_plan_reflection_ready'
      | 'conversation_closed';
    viewedAt: string | null;
    kind: 'still_on' | 'running_late' | 'need_new_time' | 'help_me' | 'report_no_show' | null;
    signaledAt: string | null;
  } | null;
  viewerOutcomeResolution: {
    status:
      | 'no_outcome_resolution_needed'
      | 'awaiting_my_outcome_resolution'
      | 'outcome_resolution_ready'
      | 'plan_happened'
      | 'plan_did_not_happen'
      | 'needs_recovery'
      | 'interested_in_second_date'
      | 'not_sure_yet'
      | 'graceful_close'
      | 'safety_follow_up'
      | 'conversation_closed';
    viewedAt: string | null;
    intent:
      | 'happened_and_interested'
      | 'happened_not_sure'
      | 'happened_not_continuing'
      | 'did_not_happen_need_recovery'
      | 'did_not_happen_not_continuing'
      | 'need_concierge_help'
      | 'felt_unsafe'
      | null;
    respondedAt: string | null;
    needsResponse: boolean;
    needsRecovery: boolean;
    needsSafetyFollowUp: boolean;
  } | null;
  viewerNextStep: {
    viewedAt: string | null;
    intent:
      | 'help_me_plan_second_date'
      | 'i_want_more_chat_first'
      | 'not_ready_yet'
      | 'help_me_close_kindly'
      | 'i_need_concierge_help'
      | null;
    respondedAt: string | null;
    needsReview: boolean;
    canRespond: boolean;
    wantsSecondDateHelp: boolean;
    wantsMoreChatFirst: boolean;
    wantsToPause: boolean;
    wantsClosureHelp: boolean;
    wantsConciergeHelp: boolean;
  } | null;
  nextStepAlignment: {
    status:
      | 'no_next_step_needed'
      | 'second_date_possible'
      | 'ready_for_second_date_proposal'
      | 'keep_it_light_for_now'
      | 'waiting_on_more_time'
      | 'graceful_close_recommended'
      | 'concierge_follow_up_available'
      | 'safety_follow_up_active'
      | 'conversation_closed';
    title: string;
    summary: string;
    recommendedAction: string;
    showSafetyReminder: boolean;
  } | null;
  outcomeAlignment: {
    status:
      | 'no_alignment_needed'
      | 'awaiting_other_outcome'
      | 'mutual_second_date_ready'
      | 'mutual_not_sure'
      | 'one_sided_interest'
      | 'needs_concierge_follow_up'
      | 'graceful_close_ready'
      | 'safety_follow_up'
      | 'conversation_closed';
    title: string;
    summary: string;
    recommendedAction: string;
    canAskConciergeHelp: boolean;
    canDraftSecondDateMessage: boolean;
    canPause: boolean;
    canClose: boolean;
    showSafetyReminder: boolean;
  } | null;
} | null;

function buildPlanFixture(
  overrides: Partial<NonNullable<PlanFixture>> = {},
): NonNullable<PlanFixture> {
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
    },
    viewerOutcomeResolution: null,
    viewerNextStep: null,
    nextStepAlignment: null,
    outcomeAlignment: null,
    ...overrides,
  };
}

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
  let currentPlan = plan;
  let warmIntroViewedCount = 0;
  let warmIntroResponseCount = 0;
  let planResponseViewedCount = 0;
  let planResponseCount = 0;
  let dateDayViewedCount = 0;
  let dateDaySignalCount = 0;
  let outcomeResolutionViewedCount = 0;
  let outcomeResolutionCount = 0;
  let nextStepViewedCount = 0;
  let nextStepCount = 0;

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
              chemistryRerank: {
                eligible: true,
                applied: true,
                state: 'applied',
                reason: 'applied',
                confidenceBucket: 'high',
                boostBand: 'small',
              },
              plan: currentPlan,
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
          plan: currentPlan,
          warmIntro,
          chemistryRerank: {
            eligible: true,
            applied: true,
            state: 'applied',
            reason: 'applied',
            confidenceBucket: 'high',
            boostBand: 'small',
          },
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

  await context.route(
    apiPath('/v1/me/matches/match-1/warm-intro-response(?:\\?.*)?'),
    async (route) => {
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
                  status:
                    intent === 'need_help' ? 'intro_help_requested' : warmIntro.resolution.status,
                  waitingOn: intent === 'need_help' ? 'none' : warmIntro.resolution.waitingOn,
                  viewerAskedForHelp: intent === 'need_help',
                },
              }
            : null,
        }),
      });
    },
  );

  await context.route(apiPath('/v1/me/matches/match-1/date-day-viewed(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    dateDayViewedCount += 1;
    currentPlan = currentPlan
      ? {
          ...currentPlan,
          viewerDayOf: currentPlan.viewerDayOf
            ? {
                ...currentPlan.viewerDayOf,
                viewedAt: now,
              }
            : null,
        }
      : null;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        plan: currentPlan,
      }),
    });
  });

  await context.route(apiPath('/v1/me/matches/match-1/date-day-signal(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    dateDaySignalCount += 1;
    const postData = route.request().postDataJSON() as {
      kind?: 'still_on' | 'running_late' | 'need_new_time' | 'help_me' | 'report_no_show';
    };
    const kind = postData?.kind ?? 'still_on';
    const status =
      kind === 'still_on'
        ? 'all_set_for_plan'
        : kind === 'help_me'
          ? 'needs_day_of_help'
          : kind === 'report_no_show'
            ? 'possible_no_show_help_available'
            : 'running_late_or_change_requested';
    currentPlan = currentPlan
      ? {
          ...currentPlan,
          viewerDayOf: {
            status,
            viewedAt: currentPlan.viewerDayOf?.viewedAt ?? now,
            kind,
            signaledAt: now,
          },
        }
      : null;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        plan: currentPlan,
      }),
    });
  });

  await context.route(apiPath('/v1/me/matches/match-1/plan-response-viewed(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    planResponseViewedCount += 1;
    currentPlan = currentPlan
      ? {
          ...currentPlan,
          viewerResponse: {
            status: 'plan_response_ready',
            viewedAt: now,
            intent: currentPlan.viewerResponse?.intent ?? null,
            respondedAt: currentPlan.viewerResponse?.respondedAt ?? null,
            needsResponse: true,
            needsRecovery: false,
          },
        }
      : null;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        plan: currentPlan,
      }),
    });
  });

  await context.route(apiPath('/v1/me/matches/match-1/plan-response(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    planResponseCount += 1;
    const postData = route.request().postDataJSON() as { intent?: string };
    const intent = postData?.intent ?? 'need_different_time';
    const status =
      intent === 'confirm_interest'
        ? 'plan_confirmed'
        : intent === 'need_different_time'
          ? 'needs_new_time'
          : intent === 'ask_concierge_for_help'
            ? 'not_ready_to_confirm'
            : 'not_ready_to_confirm';
    currentPlan = currentPlan
      ? {
          ...currentPlan,
          viewerResponse: {
            status,
            viewedAt: currentPlan.viewerResponse?.viewedAt ?? now,
            intent:
              intent === 'confirm_interest' ||
              intent === 'need_different_time' ||
              intent === 'need_more_chat_first' ||
              intent === 'not_interested_in_this_plan' ||
              intent === 'ask_concierge_for_help'
                ? intent
                : null,
            respondedAt: now,
            needsResponse: false,
            needsRecovery: status === 'needs_new_time' || status === 'not_ready_to_confirm',
          },
        }
      : null;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        plan: currentPlan,
      }),
    });
  });

  await context.route(apiPath('/v1/me/matches/match-1/next-step-viewed(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    nextStepViewedCount += 1;
    currentPlan = currentPlan
      ? {
          ...currentPlan,
          viewerNextStep: {
            viewedAt: now,
            intent: currentPlan.viewerNextStep?.intent ?? null,
            respondedAt: currentPlan.viewerNextStep?.respondedAt ?? null,
            needsReview: false,
            canRespond: true,
            wantsSecondDateHelp: currentPlan.viewerNextStep?.wantsSecondDateHelp ?? false,
            wantsMoreChatFirst: currentPlan.viewerNextStep?.wantsMoreChatFirst ?? false,
            wantsToPause: currentPlan.viewerNextStep?.wantsToPause ?? false,
            wantsClosureHelp: currentPlan.viewerNextStep?.wantsClosureHelp ?? false,
            wantsConciergeHelp: currentPlan.viewerNextStep?.wantsConciergeHelp ?? false,
          },
        }
      : null;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        plan: currentPlan,
      }),
    });
  });

  await context.route(apiPath('/v1/me/matches/match-1/next-step(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    nextStepCount += 1;
    const postData = route.request().postDataJSON() as {
      intent?:
        | 'help_me_plan_second_date'
        | 'i_want_more_chat_first'
        | 'not_ready_yet'
        | 'help_me_close_kindly'
        | 'i_need_concierge_help';
    };
    const intent = postData?.intent ?? 'help_me_plan_second_date';
    const nextStepStatus =
      intent === 'help_me_plan_second_date'
        ? 'ready_for_second_date_proposal'
        : intent === 'i_want_more_chat_first'
          ? 'keep_it_light_for_now'
          : intent === 'not_ready_yet'
            ? 'waiting_on_more_time'
            : intent === 'help_me_close_kindly'
              ? 'graceful_close_recommended'
              : 'concierge_follow_up_available';
    const nextStepSummary =
      nextStepStatus === 'ready_for_second_date_proposal'
        ? {
            title: 'You are ready to shape a second-date ask',
            summary:
              'Your private next-step choice is on file, and the shared post-date signals support one low-pressure second-date proposal.',
            recommendedAction:
              'Keep the ask specific, public, and easy to answer. Concierge can help you word it without overcommitting.',
            showSafetyReminder: false,
          }
        : nextStepStatus === 'keep_it_light_for_now'
          ? {
              title: 'Keep this light for now',
              summary:
                'The shared post-date picture is not strong enough for a more committed push. A slower, lighter follow-up is more truthful than forcing clarity.',
              recommendedAction:
                'Save that you want more chat first, or ask concierge for a gentle bridge message that keeps pressure low.',
              showSafetyReminder: false,
            }
          : nextStepStatus === 'waiting_on_more_time'
            ? {
                title: 'Give it more time',
                summary:
                  'This next step is still settling. That can mean the mutual post-date picture is incomplete, or that you want to pause before deciding.',
                recommendedAction:
                  'Leave room, avoid over-pushing, and use concierge if you want help naming the cleanest pause.',
                showSafetyReminder: false,
              }
            : nextStepStatus === 'graceful_close_recommended'
              ? {
                  title: 'A respectful close is available',
                  summary:
                    'The shared post-date picture points toward a calm close rather than more momentum.',
                  recommendedAction:
                    'If you want to close this kindly, save that choice and use concierge to shape one short, respectful note.',
                  showSafetyReminder: false,
                }
              : {
                  title: 'Concierge follow-up is the safest next move',
                  summary:
                    'This is not a clean second-date or clean-close situation. Support, recovery, or phrasing help is more truthful than forcing a decision alone.',
                  recommendedAction:
                    'Ask concierge for help before you send another message, especially if the thread feels fragile or unclear.',
                  showSafetyReminder: false,
                };
    currentPlan = currentPlan
      ? {
          ...currentPlan,
          viewerNextStep: {
            viewedAt: currentPlan.viewerNextStep?.viewedAt ?? now,
            intent,
            respondedAt: now,
            needsReview: false,
            canRespond: true,
            wantsSecondDateHelp: intent === 'help_me_plan_second_date',
            wantsMoreChatFirst: intent === 'i_want_more_chat_first',
            wantsToPause: intent === 'not_ready_yet',
            wantsClosureHelp: intent === 'help_me_close_kindly',
            wantsConciergeHelp: intent === 'i_need_concierge_help',
          },
          nextStepAlignment: {
            status: nextStepStatus,
            ...nextStepSummary,
          },
        }
      : null;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        plan: currentPlan,
      }),
    });
  });

  await context.route(
    apiPath('/v1/me/matches/match-1/outcome-resolution-viewed(?:\\?.*)?'),
    (route) => {
      if (fulfillPreflight(route)) return;
      outcomeResolutionViewedCount += 1;
      currentPlan = currentPlan
        ? {
            ...currentPlan,
            viewerOutcomeResolution: currentPlan.viewerOutcomeResolution
              ? {
                  ...currentPlan.viewerOutcomeResolution,
                  status: 'outcome_resolution_ready',
                  viewedAt: now,
                }
              : {
                  status: 'outcome_resolution_ready',
                  viewedAt: now,
                  intent: null,
                  respondedAt: null,
                  needsResponse: true,
                  needsRecovery: false,
                  needsSafetyFollowUp: false,
                },
          }
        : null;
      route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        body: JSON.stringify({
          ok: true,
          plan: currentPlan,
        }),
      });
    },
  );

  await context.route(apiPath('/v1/me/matches/match-1/outcome-resolution(?:\\?.*)?'), (route) => {
    if (fulfillPreflight(route)) return;
    outcomeResolutionCount += 1;
    const postData = route.request().postDataJSON() as { intent?: string };
    const intent = postData?.intent ?? 'happened_and_interested';
    const status =
      intent === 'happened_and_interested'
        ? 'interested_in_second_date'
        : intent === 'happened_not_sure'
          ? 'not_sure_yet'
          : intent === 'need_concierge_help' || intent === 'did_not_happen_need_recovery'
            ? 'needs_recovery'
            : intent === 'felt_unsafe'
              ? 'safety_follow_up'
              : intent === 'did_not_happen_not_continuing'
                ? 'plan_did_not_happen'
                : 'graceful_close';
    currentPlan = currentPlan
      ? {
          ...currentPlan,
          viewerOutcomeResolution: {
            status,
            viewedAt: currentPlan.viewerOutcomeResolution?.viewedAt ?? now,
            intent:
              intent === 'happened_and_interested' ||
              intent === 'happened_not_sure' ||
              intent === 'happened_not_continuing' ||
              intent === 'did_not_happen_need_recovery' ||
              intent === 'did_not_happen_not_continuing' ||
              intent === 'need_concierge_help' ||
              intent === 'felt_unsafe'
                ? intent
                : null,
            respondedAt: now,
            needsResponse: false,
            needsRecovery: status === 'needs_recovery' || status === 'plan_did_not_happen',
            needsSafetyFollowUp: status === 'safety_follow_up',
          },
        }
      : null;
    route.fulfill({
      status: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({
        ok: true,
        plan: currentPlan,
      }),
    });
  });

  return {
    getWarmIntroViewedCount: () => warmIntroViewedCount,
    getWarmIntroResponseCount: () => warmIntroResponseCount,
    getPlanResponseViewedCount: () => planResponseViewedCount,
    getPlanResponseCount: () => planResponseCount,
    getDateDayViewedCount: () => dateDayViewedCount,
    getDateDaySignalCount: () => dateDaySignalCount,
    getOutcomeResolutionViewedCount: () => outcomeResolutionViewedCount,
    getOutcomeResolutionCount: () => outcomeResolutionCount,
    getNextStepViewedCount: () => nextStepViewedCount,
    getNextStepCount: () => nextStepCount,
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
    await expect(
      page.getByText('Keep warming this up before you lock the next step'),
    ).toBeVisible();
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
    await expect(page.getByText('Why Verami paired you')).toBeVisible();
    await expect(
      page.getByText('Optional chemistry settings lightly fine-tuned this curated match.'),
    ).toBeVisible();
    await expect(page.getByText('A good first topic')).toBeVisible();
    await expect(page.getByText('What to do next')).toBeVisible();
    await expect(page.getByText('Safety note')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Help me open' })).toBeVisible();
    await expect.poll(() => dashboardMessages.getWarmIntroViewedCount()).toBe(1);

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
    await expect.poll(() => dashboardMessages.getWarmIntroResponseCount()).toBe(1);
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
    await mockDashboardMessagesPage(page, buildPlanFixture());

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

  test('captures a same-day review and routes date-day help into concierge', async ({ page }) => {
    const dashboardMessages = await mockDashboardMessagesPage(
      page,
      buildPlanFixture({
        startsAt: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
        viewerDayOf: {
          status: 'day_of_check_in_needed',
          viewedAt: null,
          kind: null,
          signaledAt: null,
        },
      }),
    );

    await page.goto('/dashboard/messages?tab=matches&matchId=match-1');

    await expect(page.getByText('Same-day check-in is due with Ari')).toBeVisible();
    await page.getByRole('button', { name: 'I reviewed the date-day check-in' }).click();
    await expect.poll(() => dashboardMessages.getDateDayViewedCount()).toBe(1);

    await page.getByRole('button', { name: 'Need concierge help' }).click();

    await expect.poll(() => dashboardMessages.getDateDaySignalCount()).toBe(1);
    await expect(page.getByRole('heading', { name: 'Verami Concierge' })).toBeVisible();
    await expect(page.getByLabel('Mode')).toHaveValue('planner');
    await expect(
      page.getByRole('textbox', {
        name: 'Ask Verami Concierge for coaching, comms, or planning help…',
      }),
    ).toHaveValue(
      'Help me navigate a same-day blocker with Ari. Keep it calm, practical, and grounded in the current plan details.',
    );
  });

  test('shows a private post-plan check-in without claiming the date happened', async ({
    page,
  }) => {
    await mockDashboardMessagesPage(
      page,
      buildPlanFixture({
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        isPast: true,
      }),
    );

    await page.goto('/dashboard/messages?tab=matches&matchId=match-1');

    await expect(page.getByText('Private check-in', { exact: true })).toBeVisible();
    await expect(page.getByText('What we learned')).toBeVisible();
    await expect(page.getByText('Conversation resumed')).toBeVisible();
    await expect(page.getByText('This prompt does not assume the date happened.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remind me later' })).toBeVisible();
  });

  test('captures a plan response review and routes help requests into concierge', async ({
    page,
  }) => {
    const dashboardMessages = await mockDashboardMessagesPage(
      page,
      buildPlanFixture({
        viewerResponse: {
          status: 'awaiting_my_plan_response',
          viewedAt: null,
          intent: null,
          respondedAt: null,
          needsResponse: true,
          needsRecovery: false,
        },
      }),
    );

    await page.goto('/dashboard/messages?tab=matches&matchId=match-1');

    await expect(page.getByText('Review the latest plan with Ari')).toBeVisible();
    await page.getByRole('button', { name: 'I reviewed the latest plan' }).click();
    await expect.poll(() => dashboardMessages.getPlanResponseViewedCount()).toBe(1);
    await expect(page.getByText('Save your response')).toBeVisible();

    await page.getByRole('button', { name: 'Ask concierge for help' }).click();

    await expect.poll(() => dashboardMessages.getPlanResponseCount()).toBe(1);
    await expect(page.getByRole('heading', { name: 'Verami Concierge' })).toBeVisible();
    await expect(page.getByLabel('Mode')).toHaveValue('comms');
    await expect(
      page.getByRole('textbox', {
        name: 'Ask Verami Concierge for coaching, comms, or planning help…',
      }),
    ).toHaveValue(
      'Help me respond to the current plan with Ari. I want a calm, honest next step that leaves room for a different time or more chat first.',
    );
  });

  test('captures a private outcome and routes second-date help into concierge', async ({
    page,
  }) => {
    const dashboardMessages = await mockDashboardMessagesPage(
      page,
      buildPlanFixture({
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        isPast: true,
        viewerDayOf: {
          status: 'post_plan_reflection_ready',
          viewedAt: new Date().toISOString(),
          kind: 'still_on',
          signaledAt: new Date().toISOString(),
        },
        viewerOutcomeResolution: {
          status: 'awaiting_my_outcome_resolution',
          viewedAt: null,
          intent: null,
          respondedAt: null,
          needsResponse: true,
          needsRecovery: false,
          needsSafetyFollowUp: false,
        },
      }),
      null,
    );

    await page.goto('/dashboard/messages?tab=matches&matchId=match-1');

    await expect(page.getByText('Review the private outcome loop with Ari')).toBeVisible();
    await page.getByRole('button', { name: 'I reviewed the private outcome loop' }).click();
    await expect.poll(() => dashboardMessages.getOutcomeResolutionViewedCount()).toBe(1);

    await page.getByRole('button', { name: /It happened, open to another date/i }).click();
    await expect.poll(() => dashboardMessages.getOutcomeResolutionCount()).toBe(1);
    await expect(page.getByLabel('Mode')).toHaveValue('comms');
    await expect(
      page.getByRole('textbox', {
        name: 'Ask Verami Concierge for coaching, comms, or planning help…',
      }),
    ).toHaveValue(
      'Help me send a low-pressure second-date follow-up to Ari. Keep it grounded in the fact that the first plan already happened and do not assume they feel exactly the same.',
    );
  });

  test('captures a next-step review and routes second-date help into concierge', async ({
    page,
  }) => {
    const dashboardMessages = await mockDashboardMessagesPage(
      page,
      buildPlanFixture({
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        isPast: true,
        viewerDayOf: {
          status: 'post_plan_reflection_ready',
          viewedAt: new Date().toISOString(),
          kind: 'still_on',
          signaledAt: new Date().toISOString(),
        },
        viewerOutcomeResolution: {
          status: 'interested_in_second_date',
          viewedAt: new Date().toISOString(),
          intent: 'happened_and_interested',
          respondedAt: new Date().toISOString(),
          needsResponse: false,
          needsRecovery: false,
          needsSafetyFollowUp: false,
        },
        viewerNextStep: {
          viewedAt: null,
          intent: null,
          respondedAt: null,
          needsReview: true,
          canRespond: false,
          wantsSecondDateHelp: false,
          wantsMoreChatFirst: false,
          wantsToPause: false,
          wantsClosureHelp: false,
          wantsConciergeHelp: false,
        },
        nextStepAlignment: {
          status: 'second_date_possible',
          title: 'Another date looks possible',
          summary:
            'The shared post-date picture is strong enough to support a low-pressure second-date move, but nothing is auto-agreed yet.',
          recommendedAction:
            'If you want to keep going, save that you want second-date help and then draft one simple public proposal.',
          showSafetyReminder: false,
        },
        outcomeAlignment: {
          status: 'mutual_second_date_ready',
          title: 'There is enough shared signal to keep going',
          summary:
            'The private post-date signals are aligned enough that a second date is a truthful option.',
          recommendedAction:
            'If you want to keep going, shape one specific, low-pressure next step instead of forcing certainty.',
          canAskConciergeHelp: true,
          canDraftSecondDateMessage: true,
          canPause: true,
          canClose: false,
          showSafetyReminder: false,
        },
      }),
      null,
    );

    await page.goto('/dashboard/messages?tab=matches&matchId=match-1');

    await expect(page.getByText('Ari next-step guidance')).toBeVisible();
    await expect(page.getByText('Another date looks possible')).toBeVisible();

    await page.getByRole('button', { name: 'I reviewed the next-step loop' }).click();
    await expect.poll(() => dashboardMessages.getNextStepViewedCount()).toBe(1);

    await page.getByRole('button', { name: 'Help me plan a second date' }).click();
    await expect.poll(() => dashboardMessages.getNextStepCount()).toBe(1);
    await expect(page.getByLabel('Mode')).toHaveValue('comms');
    await expect(
      page.getByRole('textbox', {
        name: 'Ask Verami Concierge for coaching, comms, or planning help…',
      }),
    ).toHaveValue(
      'Help me draft one low-pressure second-date follow-up to Ari. Keep it grounded in our first date and make the invite easy to answer without assuming certainty.',
    );
  });

  test('shows member-safe mutual next-step guidance when post-date signals are still asymmetric', async ({
    page,
  }) => {
    await mockDashboardMessagesPage(
      page,
      buildPlanFixture({
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        isPast: true,
        viewerDayOf: {
          status: 'post_plan_reflection_ready',
          viewedAt: new Date().toISOString(),
          kind: 'still_on',
          signaledAt: new Date().toISOString(),
        },
        viewerOutcomeResolution: {
          status: 'interested_in_second_date',
          viewedAt: new Date().toISOString(),
          intent: 'happened_and_interested',
          respondedAt: new Date().toISOString(),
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
      }),
      null,
    );

    await page.goto('/dashboard/messages?tab=matches&matchId=match-1');

    await expect(page.getByText('Ari mutual next step')).toBeVisible();
    await expect(page.getByText('There is not clear mutual momentum yet')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Pause for now' })).toBeVisible();
    await expect(page.getByText(/they passed/i)).toHaveCount(0);
  });
});
