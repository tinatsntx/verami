import { describe, expect, it } from 'vitest';

import {
  buildConciergeActionability,
  buildConciergeDraft,
  buildMatchFollowThroughSummary,
  buildMemberReliabilitySummary,
  type MatchDossier,
  type MatchFollowThroughSummary,
  type MemberDossier,
} from './conciergeActionability';

function createMemberDossier(): MemberDossier {
  return {
    member: {
      id: 'member-a',
      displayName: 'Avery',
      email: 'avery@example.com',
      city: 'Dallas',
      state: 'TX',
      bio: 'Warm communicator',
      launchMode: 'IN_PILOT',
      intakeStatus: 'submitted',
      membershipTier: 'MEMBER',
      planStatus: 'active_paid',
      membershipActiveUntil: null,
      membershipSource: 'PAYPAL',
      verificationLabel: 'Phone + selfie verified',
      phoneVerified: true,
      selfieStatus: 'approved',
      faceCheckStatus: 'passed',
      moderationState: 'CLEAR',
      profileReadinessPercent: 90,
    },
    snapshotSummary: {
      relationshipIntent: 'long_term',
      ageRange: { min: 28, max: 38 },
      distanceKm: 25,
      values: ['kindness', 'consistency'],
      interests: ['coffee', 'walks'],
      dealbreakers: [],
      politicsConsent: false,
      politics: null,
    },
    relationshipProfile: {
      band: 'HIGH_SIGNAL',
      overallScore: 84,
      trustScore: 86,
      outcomeScore: 78,
      summaryBullets: ['Usually follows through once plans are explicit.'],
      behavior: {
        activeDays30: 8,
        chatsOpened30: 4,
        messagesSent30: 18,
        successfulDates90: 3,
        noShowOrFailedDates90: 0,
        reportsAgainst90: 0,
        outcomeScore: 78,
      },
    },
    counts: {
      totalMatches: 3,
      activeConversationCount: 1,
      cooledConversationCount: 0,
      pendingPlanCount: 1,
      pendingReflectionCount: 0,
      unreadMatches: 0,
      reportsAgainst90: 0,
      openModerationCases: 0,
    },
    flags: [],
    nextBestActions: [],
    recentOutcomeHighlights: [
      {
        matchId: 'match-1',
        partnerName: 'Jordan',
        planStartsAt: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
        submittedAt: new Date().toISOString(),
        followUpInterest: 'yes',
        connection: 4,
        logistics: 4,
        feltSafe: 5,
        notes: 'Easy follow-through.',
      },
    ],
    relatedMatches: [],
    warmIntroLoops: [],
    queueState: {
      bucket: 'plan_assist_ready',
      priority: 'normal',
      reasonSummary: '1 planning thread still needs operator follow-through.',
      lastTouchedAt: new Date().toISOString(),
      latestAction: null,
      actionCount: 0,
    },
    followThrough: null,
  };
}

function createMatchDossier(overrides: Partial<MatchDossier> = {}): MatchDossier {
  const base: MatchDossier = {
    match: {
      matchId: 'match-1',
      status: 'chat_open',
      createdAt: new Date().toISOString(),
      chatOpenedAt: new Date().toISOString(),
      closesAt: null,
      introWindowClosed: false,
      lastActivityAt: new Date().toISOString(),
    },
    members: [
      {
        id: 'member-a',
        displayName: 'Avery',
        email: 'avery@example.com',
        age: 32,
        city: 'Dallas',
        state: 'TX',
        membershipTier: 'MEMBER',
        verificationLabel: 'Phone + selfie verified',
        phoneVerified: true,
        selfieStatus: 'approved',
        moderationState: 'CLEAR',
        snapshotSummary: {
          relationshipIntent: 'long_term',
          ageRange: { min: 28, max: 38 },
          distanceKm: 25,
          values: ['kindness', 'consistency'],
          interests: ['coffee', 'walks'],
          dealbreakers: [],
          politicsConsent: false,
          politics: null,
        },
      },
      {
        id: 'member-b',
        displayName: 'Jordan',
        email: 'jordan@example.com',
        age: 33,
        city: 'Dallas',
        state: 'TX',
        membershipTier: 'MEMBER',
        verificationLabel: 'Phone verified',
        phoneVerified: true,
        selfieStatus: 'pending',
        moderationState: 'CLEAR',
        snapshotSummary: {
          relationshipIntent: 'long_term',
          ageRange: { min: 29, max: 39 },
          distanceKm: 20,
          values: ['kindness', 'consistency'],
          interests: ['coffee', 'music'],
          dealbreakers: [],
          politicsConsent: false,
          politics: null,
        },
      },
    ],
    conversation: {
      messageCount: 3,
      reciprocalExchange: true,
      lastMessage: {
        senderId: 'member-b',
        senderName: 'Jordan',
        text: 'Thursday works for me.',
        createdAt: new Date().toISOString(),
      },
    },
    plan: null,
    dateStake: null,
    warmIntroLoop: null,
    chemistryInfluence: [],
    experiments: [],
    safety: {
      pairReportCount: 0,
      openModerationCases: 0,
    },
    queueState: {
      bucket: 'plan_assist_ready',
      priority: 'normal',
      reasonSummary: 'An upcoming confirmed plan still needs operator follow-through.',
      lastTouchedAt: new Date().toISOString(),
      latestAction: null,
      actionCount: 0,
    },
    followThrough: null,
  };

  return {
    ...base,
    ...overrides,
    match: { ...base.match, ...(overrides.match ?? {}) },
    conversation: { ...base.conversation, ...(overrides.conversation ?? {}) },
    safety: { ...base.safety, ...(overrides.safety ?? {}) },
    members: overrides.members ?? base.members,
    plan: overrides.plan ?? base.plan,
    dateStake: overrides.dateStake ?? base.dateStake,
    warmIntroLoop: overrides.warmIntroLoop ?? base.warmIntroLoop,
    experiments: overrides.experiments ?? base.experiments,
    followThrough: overrides.followThrough ?? base.followThrough,
  };
}

function createFollowThroughSummary(
  overrides: Partial<MatchFollowThroughSummary> = {},
): MatchFollowThroughSummary {
  return {
    primaryStatus: 'conversation_stalled',
    queueBucket: 'conversation_stalled',
    attentionLevel: 'normal',
    recommendedAction: 'conversation_reengagement',
    trajectory: 'The thread cooled after an initial exchange.',
    currentFrictionPoint: 'The latest live conversation signal is stale.',
    recommendedActionText: 'Confirm whether a light re-engagement still makes sense.',
    reasonSummary: 'The thread needs one current signal before concierge pushes momentum.',
    lastMeaningfulAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
    lastMeaningfulEvent: 'Last reply is outside the fresh follow-through window.',
    stalenessBucket: 'stale',
    operatorHelpAvailable: false,
    safetyActive: false,
    safetyFlags: [],
    trustFlags: [],
    bullets: [],
    ...overrides,
  };
}

describe('conciergeActionability', () => {
  it('holds for safety review when safety signals are present', () => {
    const actionability = buildConciergeActionability(
      createMatchDossier({
        safety: { pairReportCount: 1, openModerationCases: 0 },
      }),
      createMemberDossier(),
    );

    expect(actionability?.state).toBe('hold_for_safety_review');
    expect(actionability?.suggestedPromptFamily).toBe('safety_support_check_in');
    expect(actionability?.decisionQuality).toBe('safety_first');
    expect(actionability?.decisionQualityCaution).toContain('Review the safety context first');
    expect(actionability?.operatorDraftPosture).toBe('support_first');
    expect(actionability?.operatorDraftPostureSummary).toContain('Support-first');
  });

  it('recommends a plan prompt once the exchange is reciprocal', () => {
    const actionability = buildConciergeActionability(createMatchDossier(), createMemberDossier());

    expect(actionability?.state).toBe('planning_ready');
    expect(actionability?.suggestedPromptFamily).toBe('light_plan_ask');
    expect(actionability?.planReadiness?.state).toBe('ready_for_light_plan_ask');
    expect(actionability?.decisionQuality).toBe('clear_next_step');
    expect(actionability?.decisionQualitySummary).toContain('supported by live match state');
    expect(actionability?.operatorDraftPosture).toBe('direct_reversible');
    expect(actionability?.operatorDraftPostureSummary).toContain('Direct but reversible');
  });

  it('keeps chemistry influence subordinate when a bounded rerank was applied', () => {
    const actionability = buildConciergeActionability(
      createMatchDossier({
        chemistryInfluence: [
          {
            memberId: 'member-a',
            memberName: 'Avery',
            counterpartId: 'member-b',
            counterpartName: 'Jordan',
            eligible: true,
            applied: true,
            state: 'applied',
            reason: 'applied',
            confidenceBucket: 'high',
            boostBand: 'small',
          },
        ],
      }),
      createMemberDossier(),
    );

    expect(actionability?.chemistryContext).toContain('lightly influenced');
    expect(actionability?.chemistryContext).toContain('trust, consent, and live journey signals');
  });

  it('flags mixed decision quality when chemistry assist is present before reciprocal exchange', () => {
    const actionability = buildConciergeActionability(
      createMatchDossier({
        conversation: {
          messageCount: 1,
          reciprocalExchange: false,
          lastMessage: {
            senderId: 'member-a',
            senderName: 'Avery',
            text: 'Would coffee feel easy this week?',
            createdAt: new Date().toISOString(),
          },
        },
        chemistryInfluence: [
          {
            memberId: 'member-a',
            memberName: 'Avery',
            counterpartId: 'member-b',
            counterpartName: 'Jordan',
            eligible: true,
            applied: true,
            state: 'applied',
            reason: 'applied',
            confidenceBucket: 'high',
            boostBand: 'small',
          },
        ],
      }),
      createMemberDossier(),
    );

    expect(actionability?.decisionQuality).toBe('mixed_signals');
    expect(actionability?.decisionQualitySummary).toContain(
      'has not shown reciprocal exchange yet',
    );
    expect(actionability?.decisionQualityCaution).toContain('Treat chemistry as background only');
    expect(actionability?.suggestedPromptFamily).toBe('opening_move_assist');
    expect(actionability?.operatorDraftPosture).toBe('clarify_or_hold');
  });

  it('flags stale decision quality when experiment context exists but follow-through is stale', () => {
    const actionability = buildConciergeActionability(
      createMatchDossier({
        followThrough: createFollowThroughSummary(),
        experiments: [
          {
            userId: 'member-a',
            userLabel: 'Avery',
            key: 'conversation_reengagement_v1',
            variant: 'gentle_reconnect',
            memberVisible: true,
            copyFamily: 'gentle',
            latestExposureSurface: 'conversation_reengagement.exposed:dashboard_messages',
            latestExposureAt: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString(),
            latestOutcomeType: null,
            latestOutcomeAt: null,
          },
        ],
      }),
      createMemberDossier(),
    );

    expect(actionability?.decisionQuality).toBe('stale_context');
    expect(actionability?.decisionQualitySummary).toContain('live match signal is stale');
    expect(actionability?.decisionQualityCaution).toContain('Confirm current member intent');
    expect(actionability?.suggestedPromptFamily).toBe('reengagement_assist');
    expect(actionability?.operatorDraftPosture).toBe('fresh_intent_check');
  });

  it('explains when chemistry was available but the bounded rerank held baseline ordering', () => {
    const actionability = buildConciergeActionability(
      createMatchDossier({
        chemistryInfluence: [
          {
            memberId: 'member-a',
            memberName: 'Avery',
            counterpartId: 'member-b',
            counterpartName: 'Jordan',
            eligible: true,
            applied: false,
            state: 'eligible',
            reason: 'control',
            confidenceBucket: null,
            boostBand: 'none',
          },
        ],
      }),
      createMemberDossier(),
    );

    expect(actionability?.chemistryContext).toBe(
      'Chemistry was available for this match, but the bounded rerank held the baseline curated order.',
    );
  });

  it('adds one bounded operator-only experiment context note when assignment context is present', () => {
    const actionability = buildConciergeActionability(
      createMatchDossier({
        experiments: [
          {
            userId: 'member-a',
            userLabel: 'Avery',
            key: 'warm_intro_guidance_v1',
            variant: 'affirming_bridge',
            memberVisible: true,
            copyFamily: 'affirming',
            latestExposureSurface: 'intro_guidance.exposed:dashboard_matches_warm_intro',
            latestExposureAt: new Date().toISOString(),
            latestOutcomeType: 'intro_guidance.chat_started',
            latestOutcomeAt: new Date().toISOString(),
          },
          {
            userId: 'member-b',
            userLabel: 'Jordan',
            key: 'proposal_assist_v1',
            variant: 'specific_proposal',
            memberVisible: true,
            copyFamily: 'specific',
            latestExposureSurface: 'proposal_assist.exposed:dashboard_messages_plan_readiness',
            latestExposureAt: new Date().toISOString(),
            latestOutcomeType: null,
            latestOutcomeAt: null,
          },
        ],
      }),
      createMemberDossier(),
    );

    expect(actionability?.experimentContext).toBe(
      'Experiment context is present for warm intro and proposal assist. Use it as operator-only decision context, not a member-facing score or automation trigger.',
    );
  });

  it('flags mixed decision quality when experiment context is outweighed by live recovery work', () => {
    const actionability = buildConciergeActionability(
      createMatchDossier({
        followThrough: createFollowThroughSummary({
          primaryStatus: 'plan_recovery',
          queueBucket: 'plan_recovery',
          attentionLevel: 'high',
          recommendedAction: 'plan_recovery',
          recommendedActionText: 'Recover the current plan before any proposal assist copy.',
          reasonSummary: 'A member asked for a different time, so recovery comes first.',
          stalenessBucket: 'fresh',
          operatorHelpAvailable: true,
        }),
        experiments: [
          {
            userId: 'member-b',
            userLabel: 'Jordan',
            key: 'proposal_assist_v1',
            variant: 'specific_proposal',
            memberVisible: true,
            copyFamily: 'specific',
            latestExposureSurface: 'proposal_assist.exposed:dashboard_messages_plan_readiness',
            latestExposureAt: new Date().toISOString(),
            latestOutcomeType: null,
            latestOutcomeAt: null,
          },
        ],
      }),
      createMemberDossier(),
    );

    expect(actionability?.decisionQuality).toBe('mixed_signals');
    expect(actionability?.decisionQualitySummary).toContain(
      'live follow-through is the stronger signal',
    );
    expect(actionability?.decisionQualityCaution).toContain('do not let it override recovery');
    expect(actionability?.operatorDraftPosture).toBe('clarify_or_hold');
  });

  it('maps the shared follow-through summary into queue-driven operator actionability', () => {
    const actionability = buildConciergeActionability(
      createMatchDossier({
        followThrough: {
          primaryStatus: 'date_day_attention',
          queueBucket: 'date_day_attention',
          attentionLevel: 'high',
          recommendedAction: 'date_day_support',
          trajectory: 'A live plan reached the date-day window.',
          currentFrictionPoint: 'A member asked concierge for same-day help.',
          recommendedActionText: 'Offer one calm same-day support path.',
          reasonSummary:
            'A member explicitly asked concierge for same-day help before the plan can settle cleanly.',
          lastMeaningfulAt: new Date().toISOString(),
          lastMeaningfulEvent: 'Date-day signal saved.',
          stalenessBucket: 'fresh',
          operatorHelpAvailable: true,
          safetyActive: false,
          safetyFlags: [],
          trustFlags: [],
          bullets: [],
        },
        plan: {
          id: 'plan-1',
          status: 'confirmed',
          activity: 'Coffee',
          venue: 'Oak Cliff',
          startsAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
          updatedAt: new Date().toISOString(),
          isPast: false,
          feedbacks: [],
          responseLoop: null,
          dayOfLoop: {
            status: 'needs_day_of_help',
            memberStates: [],
            waitingOnMemberIds: [],
            viewedMemberIds: [],
            pendingSignalMemberIds: [],
            stillOnMemberIds: [],
            runningLateMemberIds: [],
            needsNewTimeMemberIds: [],
            helpRequestedMemberIds: ['member-b'],
            noShowReportedMemberIds: [],
            latestSignalAt: new Date().toISOString(),
            allSet: false,
            needsRecovery: true,
          },
          outcomeLoop: null,
          alignmentLoop: null,
          nextStepLoop: null,
        },
      }),
      createMemberDossier(),
    );

    expect(actionability?.state).toBe('date_day_help_requested');
    expect(actionability?.suggestedPromptFamily).toBe('day_of_help');
    expect(actionability?.priority).toBe('high');
    expect(actionability?.decisionQuality).toBe('needs_human_judgment');
    expect(actionability?.operatorDraftPosture).toBe('soft_scaffold');
  });

  it('prioritizes opening-move assist when mutual interest or concierge help is already on file', () => {
    const helpRequested = buildConciergeActionability(
      createMatchDossier({
        conversation: {
          messageCount: 0,
          reciprocalExchange: false,
          lastMessage: null,
        },
        warmIntroLoop: {
          packetId: 'warm-intro-1',
          status: 'intro_help_requested',
          label: 'Concierge help requested',
          summary: 'Jordan asked concierge for help opening this match.',
          createdAt: new Date().toISOString(),
          surfacedAt: new Date().toISOString(),
          latestResponseAt: new Date().toISOString(),
          memberStates: [],
          conversionSignals: ['Jordan asked concierge for help opening this match.'],
          waitingOnMemberIds: [],
          mutualInterest: false,
          openerReady: false,
          openerSentOrChatStarted: false,
          conversationStartedAt: null,
        },
      }),
      createMemberDossier(),
    );
    const openerReady = buildConciergeActionability(
      createMatchDossier({
        conversation: {
          messageCount: 0,
          reciprocalExchange: false,
          lastMessage: null,
        },
        warmIntroLoop: {
          packetId: 'warm-intro-2',
          status: 'intro_mutual_interest',
          label: 'Mutual interest',
          summary: 'Both members are warm enough to move forward.',
          createdAt: new Date().toISOString(),
          surfacedAt: new Date().toISOString(),
          latestResponseAt: new Date().toISOString(),
          memberStates: [],
          conversionSignals: ['Both members responded positively.'],
          waitingOnMemberIds: [],
          mutualInterest: true,
          openerReady: true,
          openerSentOrChatStarted: false,
          conversationStartedAt: null,
        },
      }),
      createMemberDossier(),
    );

    expect(helpRequested?.state).toBe('opener_ready');
    expect(helpRequested?.suggestedPromptFamily).toBe('opening_move_assist');
    expect(openerReady?.state).toBe('opener_ready');
    expect(openerReady?.suggestedPromptFamily).toBe('opening_move_assist');
  });

  it('uses a warm handoff follow-up once chat starts after the intro but the thread is still early', () => {
    const match = createMatchDossier({
      conversation: {
        messageCount: 1,
        reciprocalExchange: false,
        lastMessage: {
          senderId: 'member-a',
          senderName: 'Avery',
          text: 'Hey, would a simple coffee sometime this week feel easy?',
          createdAt: new Date().toISOString(),
        },
      },
      warmIntroLoop: {
        packetId: 'warm-intro-3',
        status: 'opener_sent_or_chat_started',
        label: 'Chat started after intro',
        summary: 'The intro already converted into a live opener, but the handoff is still fresh.',
        createdAt: new Date().toISOString(),
        surfacedAt: new Date().toISOString(),
        latestResponseAt: new Date().toISOString(),
        memberStates: [],
        conversionSignals: ['Avery sent the first real opener.'],
        waitingOnMemberIds: [],
        mutualInterest: true,
        openerReady: true,
        openerSentOrChatStarted: true,
        conversationStartedAt: new Date().toISOString(),
      },
    });

    const actionability = buildConciergeActionability(match, createMemberDossier());
    const draft = buildConciergeDraft(
      'opening_move_assist',
      match,
      createMemberDossier(),
      actionability,
    );

    expect(actionability?.state).toBe('opener_sent_waiting');
    expect(actionability?.suggestedPromptFamily).toBe('opening_move_assist');
    expect(draft?.title).toBe('Opening-move assist');
  });

  it('builds a reflection follow-up draft after a past plan without reflections', () => {
    const member = createMemberDossier();
    const match = createMatchDossier({
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Oak Cliff',
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
        isPast: true,
        feedbacks: [],
        responseLoop: null,
        dayOfLoop: null,
        outcomeLoop: null,
      },
    });

    const actionability = buildConciergeActionability(match, member);
    const draft = buildConciergeDraft('reflection_follow_up', match, member, actionability);

    expect(actionability?.state).toBe('post_plan_reflection_needed');
    expect(draft?.draft).toContain('quick private follow-up');
  });

  it('builds a same-day recovery draft when date-day help is requested', () => {
    const member = createMemberDossier();
    const match = createMatchDossier({
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Oak Cliff',
        startsAt: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
        isPast: false,
        feedbacks: [],
        responseLoop: null,
        dayOfLoop: {
          status: 'needs_day_of_help',
          memberStates: [
            {
              memberId: 'member-a',
              memberName: 'Avery',
              status: 'all_set_for_plan',
              viewedAt: new Date().toISOString(),
              kind: 'still_on',
              signaledAt: new Date().toISOString(),
              feedbackSubmitted: false,
            },
            {
              memberId: 'member-b',
              memberName: 'Jordan',
              status: 'needs_day_of_help',
              viewedAt: new Date().toISOString(),
              kind: 'help_me',
              signaledAt: new Date().toISOString(),
              feedbackSubmitted: false,
            },
          ],
          waitingOnMemberIds: [],
          viewedMemberIds: ['member-a', 'member-b'],
          pendingSignalMemberIds: [],
          stillOnMemberIds: ['member-a'],
          runningLateMemberIds: [],
          needsNewTimeMemberIds: [],
          helpRequestedMemberIds: ['member-b'],
          noShowReportedMemberIds: [],
          latestSignalAt: new Date().toISOString(),
          allSet: false,
          needsRecovery: true,
        },
        outcomeLoop: null,
      },
    });

    const actionability = buildConciergeActionability(match, member);
    const draft = buildConciergeDraft('day_of_help', match, member, actionability);

    expect(actionability?.state).toBe('date_day_help_requested');
    expect(actionability?.suggestedPromptFamily).toBe('day_of_help');
    expect(draft?.title).toBe('Date-day help');
    expect(draft?.draft).toContain('do not need to force today’s plan as written');
  });

  it('builds a second-date follow-up when the private outcome loop is positive', () => {
    const member = createMemberDossier();
    const match = createMatchDossier({
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Oak Cliff',
        startsAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
        isPast: true,
        feedbacks: [],
        responseLoop: null,
        dayOfLoop: null,
        outcomeLoop: {
          status: 'interested_in_second_date',
          memberStates: [
            {
              memberId: 'member-a',
              memberName: 'Avery',
              status: 'interested_in_second_date',
              viewedAt: new Date().toISOString(),
              intent: 'happened_and_interested',
              respondedAt: new Date().toISOString(),
              needsResponse: false,
              needsRecovery: false,
              needsSafetyFollowUp: false,
            },
          ],
          waitingOnMemberIds: [],
          pendingViewMemberIds: [],
          readyToRespondMemberIds: [],
          happenedMemberIds: ['member-a'],
          didNotHappenMemberIds: [],
          interestedMemberIds: ['member-a'],
          notSureMemberIds: [],
          gracefulCloseMemberIds: [],
          helpRequestedMemberIds: [],
          unsafeMemberIds: [],
          latestOutcomeAt: new Date().toISOString(),
          allResponded: false,
          needsRecovery: false,
          needsSafetyFollowUp: false,
        },
      },
    });

    const actionability = buildConciergeActionability(match, member);
    const draft = buildConciergeDraft(
      actionability?.suggestedPromptFamily ?? 'second_date_follow_up',
      match,
      member,
      actionability,
    );

    expect(actionability?.state).toBe('second_date_assist');
    expect(actionability?.suggestedPromptFamily).toBe('soft_hold_follow_up');
    expect(actionability?.decisionQuality).toBe('mixed_signals');
    expect(actionability?.decisionQualityCaution).toContain('shared green light');
    expect(actionability?.operatorDraftPosture).toBe('clarify_or_hold');
    expect(draft?.title).toBe('Soft-hold follow-up');
    expect(draft?.draft).toContain('without forcing it forward');
  });

  it('uses the mutual alignment layer for a second-date bridge when both sides are aligned', () => {
    const member = createMemberDossier();
    const match = createMatchDossier({
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Oak Cliff',
        startsAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
        isPast: true,
        feedbacks: [],
        responseLoop: null,
        dayOfLoop: null,
        outcomeLoop: null,
        alignmentLoop: {
          status: 'mutual_second_date_ready',
          memberStates: [
            {
              memberId: 'member-a',
              memberName: 'Avery',
              status: 'interested_in_second_date',
              viewedAt: new Date().toISOString(),
              intent: 'happened_and_interested',
              respondedAt: new Date().toISOString(),
              needsResponse: false,
              needsRecovery: false,
              needsSafetyFollowUp: false,
            },
            {
              memberId: 'member-b',
              memberName: 'Jordan',
              status: 'interested_in_second_date',
              viewedAt: new Date().toISOString(),
              intent: 'happened_and_interested',
              respondedAt: new Date().toISOString(),
              needsResponse: false,
              needsRecovery: false,
              needsSafetyFollowUp: false,
            },
          ],
          waitingOnMemberIds: [],
          interestedMemberIds: ['member-a', 'member-b'],
          notSureMemberIds: [],
          gracefulCloseMemberIds: [],
          helpRequestedMemberIds: [],
          unsafeMemberIds: [],
          latestAlignmentAt: new Date().toISOString(),
          mutualSecondDateReady: true,
          oneSidedInterest: false,
          needsConciergeFollowUp: false,
          needsSafetyFollowUp: false,
        },
      },
    });

    const actionability = buildConciergeActionability(match, member);
    const draft = buildConciergeDraft('second_date_bridge', match, member, actionability);

    expect(actionability?.state).toBe('second_date_assist');
    expect(actionability?.suggestedPromptFamily).toBe('second_date_bridge');
    expect(draft?.title).toBe('Second-date bridge');
  });

  it('upgrades to a specific second-date proposal when the next-step loop is already explicit', () => {
    const member = createMemberDossier();
    const match = createMatchDossier({
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Oak Cliff',
        startsAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
        isPast: true,
        feedbacks: [],
        responseLoop: null,
        dayOfLoop: null,
        outcomeLoop: null,
        alignmentLoop: null,
        nextStepLoop: {
          status: 'ready_for_second_date_proposal',
          alignmentStatus: 'mutual_second_date_ready',
          memberStates: [],
          viewedMemberIds: ['member-a'],
          waitingOnReviewMemberIds: [],
          secondDateHelpMemberIds: ['member-a'],
          keepLightMemberIds: [],
          notReadyMemberIds: [],
          closureHelpMemberIds: [],
          conciergeHelpMemberIds: [],
          latestIntentAt: new Date().toISOString(),
          recommendsSecondDateAssist: true,
          recommendsClosureAssist: false,
          recommendsConciergeIntervention: false,
          recommendsPause: false,
        },
      },
    });

    const actionability = buildConciergeActionability(match, member);
    const draft = buildConciergeDraft(
      'second_date_specific_proposal',
      match,
      member,
      actionability,
    );

    expect(actionability?.state).toBe('second_date_assist');
    expect(actionability?.suggestedPromptFamily).toBe('second_date_specific_proposal');
    expect(draft?.title).toBe('Second-date specific proposal');
  });

  it('uses the next-step keep-light bridge when the shared loop says to stay lighter', () => {
    const member = createMemberDossier();
    const match = createMatchDossier({
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Oak Cliff',
        startsAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
        isPast: true,
        feedbacks: [],
        responseLoop: null,
        dayOfLoop: null,
        outcomeLoop: null,
        alignmentLoop: null,
        nextStepLoop: {
          status: 'keep_it_light_for_now',
          alignmentStatus: 'one_sided_interest',
          memberStates: [],
          viewedMemberIds: ['member-a'],
          waitingOnReviewMemberIds: ['member-b'],
          secondDateHelpMemberIds: [],
          keepLightMemberIds: ['member-a'],
          notReadyMemberIds: [],
          closureHelpMemberIds: [],
          conciergeHelpMemberIds: [],
          latestIntentAt: new Date().toISOString(),
          recommendsSecondDateAssist: false,
          recommendsClosureAssist: false,
          recommendsConciergeIntervention: false,
          recommendsPause: true,
        },
      },
    });

    const actionability = buildConciergeActionability(match, member);
    const draft = buildConciergeDraft('keep_light_bridge', match, member, actionability);

    expect(actionability?.state).toBe('soft_hold_follow_up');
    expect(actionability?.suggestedPromptFamily).toBe('keep_light_bridge');
    expect(draft?.title).toBe('Keep-it-light bridge');
  });

  it('uses the next-step graceful-close message when the shared loop lands on closure', () => {
    const member = createMemberDossier();
    const match = createMatchDossier({
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Oak Cliff',
        startsAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
        isPast: true,
        feedbacks: [],
        responseLoop: null,
        dayOfLoop: null,
        outcomeLoop: null,
        alignmentLoop: null,
        nextStepLoop: {
          status: 'graceful_close_recommended',
          alignmentStatus: 'graceful_close_ready',
          memberStates: [],
          viewedMemberIds: ['member-a'],
          waitingOnReviewMemberIds: [],
          secondDateHelpMemberIds: [],
          keepLightMemberIds: [],
          notReadyMemberIds: [],
          closureHelpMemberIds: ['member-a'],
          conciergeHelpMemberIds: [],
          latestIntentAt: new Date().toISOString(),
          recommendsSecondDateAssist: false,
          recommendsClosureAssist: true,
          recommendsConciergeIntervention: false,
          recommendsPause: false,
        },
      },
    });

    const actionability = buildConciergeActionability(match, member);
    const draft = buildConciergeDraft('graceful_close_message', match, member, actionability);

    expect(actionability?.state).toBe('graceful_close_assist');
    expect(actionability?.suggestedPromptFamily).toBe('graceful_close_message');
    expect(draft?.title).toBe('Graceful close message');
  });

  it('keeps the operator in a soft-hold follow-up when mutual alignment is still unsettled', () => {
    const member = createMemberDossier();
    const match = createMatchDossier({
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Oak Cliff',
        startsAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
        isPast: true,
        feedbacks: [],
        responseLoop: null,
        dayOfLoop: null,
        outcomeLoop: null,
        alignmentLoop: {
          status: 'awaiting_other_outcome',
          memberStates: [
            {
              memberId: 'member-a',
              memberName: 'Avery',
              status: 'interested_in_second_date',
              viewedAt: new Date().toISOString(),
              intent: 'happened_and_interested',
              respondedAt: new Date().toISOString(),
              needsResponse: false,
              needsRecovery: false,
              needsSafetyFollowUp: false,
            },
            {
              memberId: 'member-b',
              memberName: 'Jordan',
              status: 'awaiting_my_outcome_resolution',
              viewedAt: null,
              intent: null,
              respondedAt: null,
              needsResponse: true,
              needsRecovery: false,
              needsSafetyFollowUp: false,
            },
          ],
          waitingOnMemberIds: ['member-b'],
          interestedMemberIds: ['member-a'],
          notSureMemberIds: [],
          gracefulCloseMemberIds: [],
          helpRequestedMemberIds: [],
          unsafeMemberIds: [],
          latestAlignmentAt: new Date().toISOString(),
          mutualSecondDateReady: false,
          oneSidedInterest: false,
          needsConciergeFollowUp: false,
          needsSafetyFollowUp: false,
        },
      },
    });

    const actionability = buildConciergeActionability(match, member);
    const draft = buildConciergeDraft('soft_hold_follow_up', match, member, actionability);

    expect(actionability?.state).toBe('soft_hold_follow_up');
    expect(actionability?.suggestedPromptFamily).toBe('soft_hold_follow_up');
    expect(draft?.title).toBe('Soft-hold follow-up');
  });

  it('keeps support-first posture when the private outcome loop flags safety', () => {
    const member = createMemberDossier();
    const match = createMatchDossier({
      plan: {
        id: 'plan-1',
        status: 'confirmed',
        activity: 'Coffee',
        venue: 'Oak Cliff',
        startsAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
        isPast: true,
        feedbacks: [],
        responseLoop: null,
        dayOfLoop: null,
        outcomeLoop: {
          status: 'safety_follow_up',
          memberStates: [
            {
              memberId: 'member-b',
              memberName: 'Jordan',
              status: 'safety_follow_up',
              viewedAt: new Date().toISOString(),
              intent: 'felt_unsafe',
              respondedAt: new Date().toISOString(),
              needsResponse: false,
              needsRecovery: false,
              needsSafetyFollowUp: true,
            },
          ],
          waitingOnMemberIds: [],
          pendingViewMemberIds: [],
          readyToRespondMemberIds: [],
          happenedMemberIds: [],
          didNotHappenMemberIds: [],
          interestedMemberIds: [],
          notSureMemberIds: [],
          gracefulCloseMemberIds: [],
          helpRequestedMemberIds: [],
          unsafeMemberIds: ['member-b'],
          latestOutcomeAt: new Date().toISOString(),
          allResponded: true,
          needsRecovery: false,
          needsSafetyFollowUp: true,
        },
      },
    });

    const actionability = buildConciergeActionability(match, member);
    const draft = buildConciergeDraft('safety_follow_up_support', match, member, actionability);

    expect(actionability?.state).toBe('post_date_safety_follow_up');
    expect(actionability?.suggestedPromptFamily).toBe('safety_follow_up_support');
    expect(draft?.draft).toContain('you do not need to keep engaging');
  });

  it('builds proposal-specific drafts from the shared plan readiness layer', () => {
    const member = createMemberDossier();
    const match = createMatchDossier({
      conversation: {
        messageCount: 6,
        reciprocalExchange: true,
        lastMessage: {
          senderId: 'member-b',
          senderName: 'Jordan',
          text: 'Thursday evening or Saturday afternoon both work for me.',
          createdAt: new Date().toISOString(),
        },
      },
    });

    const actionability = buildConciergeActionability(match, member);
    const draft = buildConciergeDraft('specific_plan_proposal', match, member, actionability);

    expect(actionability?.suggestedPromptFamily).toBe('specific_plan_proposal');
    expect(actionability?.planReadiness?.state).toBe('ready_for_specific_plan_proposal');
    expect(draft?.title).toBe('Specific plan proposal');
    expect(draft?.draft).toContain('one concrete option');
  });

  it('summarizes member reliability and match follow-through without numeric labels', () => {
    const memberSummary = buildMemberReliabilitySummary(createMemberDossier());
    const matchSummary = buildMatchFollowThroughSummary(createMatchDossier());

    expect(memberSummary?.summary).toContain('follows through');
    expect(matchSummary?.reasonSummary).toContain('No confirmed plan');
  });
});
