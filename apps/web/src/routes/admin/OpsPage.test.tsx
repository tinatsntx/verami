import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OpsPage } from './OpsPage';

function renderOpsPage() {
  return render(
    <MemoryRouter>
      <OpsPage />
    </MemoryRouter>,
  );
}

describe('OpsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    let conciergeActionMode: 'none' | 'created' | 'updated' = 'none';
    let savedWarmIntroAction: Record<string, unknown> | null = null;
    let savedGuidedNudgeAction: Record<string, unknown> | null = null;

    const buildWarmIntroAction = (
      payload: Record<string, any>,
      existing?: Record<string, unknown> | null,
    ) => {
      const now =
        payload.workflowStatus === 'ready'
          ? '2026-03-16T12:10:00.000Z'
          : '2026-03-16T12:00:00.000Z';
      const memberStates = savedGuidedNudgeAction
        ? [
            {
              memberId: 'member-2',
              memberName: 'Jordan',
              memberSide: 'member_b',
              lifecycleStatus: 'intro_need_help',
              responseIntent: 'need_help',
              viewedAt: '2026-03-16T12:12:00.000Z',
              respondedAt: '2026-03-16T12:18:00.000Z',
            },
          ]
        : [];
      return {
        id: existing?.id ?? 'warm-intro-1',
        targetType: 'match',
        targetId: 'match-1',
        actionType: 'warm_intro_packet',
        status: payload.status ?? 'needs_action',
        workflowStatus: payload.workflowStatus ?? 'draft',
        audience: payload.audience ?? 'both',
        summary: payload.summary ?? 'Warm intro packet ready for both members.',
        body: payload.body ?? 'Operator-only note about shared fit.',
        reasonTags: payload.reasonTags ?? ['intro_ready', 'shared_fit'],
        draftProvenance: payload.draftProvenance ?? null,
        memberStates,
        memberContent: payload.memberContent ?? {
          headline: 'This match already has enough signal to feel easy to start.',
          whyThisCouldWork: ['Both members want long-term dating and low-pressure first plans.'],
          conversationStarter: 'Ask what a simple first date looks like for them this week.',
          goodNextStep: 'Keep the first move to one easy question and one public plan idea.',
          safetyNote: 'Keep the first plan public until details feel settled.',
        },
        draftText: null,
        createdBy: 'admin-user-1',
        updatedBy: 'admin-user-1',
        assignedTo: payload.assignedTo ?? 'admin-user-1',
        createdAt: existing?.createdAt ?? '2026-03-16T12:00:00.000Z',
        updatedAt: now,
        resolvedAt:
          payload.workflowStatus === 'archived' || payload.workflowStatus === 'superseded'
            ? now
            : null,
        closedAt: null,
        warmIntro: {
          matchId: 'match-1',
          status: payload.workflowStatus ?? 'draft',
          audience: payload.audience ?? 'both',
          headline:
            payload.memberContent?.headline ??
            'This match already has enough signal to feel easy to start.',
          whyThisCouldWork: payload.memberContent?.whyThisCouldWork ?? [
            'Both members want long-term dating and low-pressure first plans.',
          ],
          conversationStarter:
            payload.memberContent?.conversationStarter ??
            'Ask what a simple first date looks like for them this week.',
          goodNextStep:
            payload.memberContent?.goodNextStep ??
            'Keep the first move to one easy question and one public plan idea.',
          safetyNote:
            payload.memberContent?.safetyNote ??
            'Keep the first plan public until details feel settled.',
          internalNote: payload.body ?? 'Operator-only note about shared fit.',
          createdBy: 'admin-user-1',
          updatedBy: 'admin-user-1',
          createdAt: existing?.createdAt ?? '2026-03-16T12:00:00.000Z',
          updatedAt: now,
          memberStates,
        },
        guidedNudge: null,
      };
    };

    const buildGuidedNudgeAction = (
      payload: Record<string, any>,
      existing?: Record<string, unknown> | null,
    ) => {
      const now =
        payload.workflowStatus === 'sent_via_existing_channel'
          ? '2026-03-16T12:20:00.000Z'
          : '2026-03-16T12:15:00.000Z';
      return {
        id: existing?.id ?? 'guided-nudge-1',
        targetType: 'match',
        targetId: 'match-1',
        actionType: 'guided_nudge',
        status: payload.status ?? 'needs_action',
        workflowStatus: payload.workflowStatus ?? 'drafted',
        audience: null,
        summary: payload.summary ?? 'Drafted a guided nudge for the quieter side.',
        body: payload.body ?? 'Only use if the thread stays one-sided through tomorrow.',
        reasonTags: payload.reasonTags ?? ['momentum_at_risk'],
        draftProvenance: payload.draftProvenance ?? existing?.draftProvenance ?? null,
        memberContent: null,
        draftText:
          payload.draftText ??
          'Hi Jordan — if you are still open to this match, one simple reply is enough to keep it moving.',
        createdBy: 'admin-user-1',
        updatedBy: 'admin-user-1',
        assignedTo: payload.assignedTo ?? 'admin-user-1',
        createdAt: existing?.createdAt ?? '2026-03-16T12:15:00.000Z',
        updatedAt: now,
        resolvedAt: payload.workflowStatus === 'dismissed' ? now : null,
        closedAt: null,
        warmIntro: null,
        guidedNudge: {
          matchId: 'match-1',
          status: payload.workflowStatus ?? 'drafted',
          summary: payload.summary ?? 'Drafted a guided nudge for the quieter side.',
          draftText:
            payload.draftText ??
            'Hi Jordan — if you are still open to this match, one simple reply is enough to keep it moving.',
          internalNote: payload.body ?? 'Only use if the thread stays one-sided through tomorrow.',
          createdBy: 'admin-user-1',
          updatedBy: 'admin-user-1',
          createdAt: existing?.createdAt ?? '2026-03-16T12:15:00.000Z',
          updatedAt: now,
        },
      };
    };

    const buildWarmIntroLoop = () => {
      const warmIntroAction = savedWarmIntroAction as Record<string, any> | null;
      if (!warmIntroAction) {
        return null;
      }

      const helpRequested = Boolean(savedGuidedNudgeAction);
      return {
        packetId: String(warmIntroAction.id),
        status: helpRequested ? 'intro_help_requested' : 'intro_pending_response',
        label: helpRequested ? 'Concierge help requested' : 'Pending response',
        summary: helpRequested
          ? 'A member explicitly asked concierge for help opening this match, so the next real action is an assistive draft or operator follow-up.'
          : 'The intro was viewed, but no explicit next-step response is on file yet.',
        createdAt: String(warmIntroAction.createdAt),
        surfacedAt: String(warmIntroAction.updatedAt),
        latestResponseAt: helpRequested ? '2026-03-16T12:18:00.000Z' : null,
        memberStates: helpRequested
          ? [
              {
                memberId: 'member-2',
                memberName: 'Jordan',
                memberSide: 'member_b',
                lifecycleStatus: 'intro_need_help',
                responseIntent: 'need_help',
                viewedAt: '2026-03-16T12:12:00.000Z',
                respondedAt: '2026-03-16T12:18:00.000Z',
              },
            ]
          : [
              {
                memberId: 'member-2',
                memberName: 'Jordan',
                memberSide: 'member_b',
                lifecycleStatus: 'intro_response_needed',
                responseIntent: null,
                viewedAt: '2026-03-16T12:12:00.000Z',
                respondedAt: null,
              },
            ],
        conversionSignals: helpRequested
          ? [
              'Jordan viewed the intro packet.',
              'Jordan asked concierge for help opening this match.',
            ]
          : ['Jordan viewed the intro packet.', 'Jordan still needs to choose the next step.'],
        waitingOnMemberIds: helpRequested ? [] : ['member-2'],
        mutualInterest: false,
        openerReady: false,
        openerSentOrChatStarted: false,
        conversationStartedAt: null,
      };
    };

    const buildMatchFollowThrough = () => ({
      primaryStatus: 'date_day_attention',
      queueBucket: 'date_day_attention',
      attentionLevel: 'high',
      recommendedAction: 'date_day_support',
      trajectory:
        'A live plan reached the date-day window, so same-day clarity now matters more than more momentum.',
      currentFrictionPoint:
        'A member asked concierge for same-day help before the current plan can settle cleanly.',
      recommendedActionText:
        'Offer one calm same-day support path: confirm, adjust the time, or move into factual recovery without inflating pressure.',
      reasonSummary:
        'A member explicitly asked concierge for same-day help before the current plan can settle cleanly.',
      lastMeaningfulAt: '2026-03-16T15:36:00.000Z',
      lastMeaningfulEvent: 'Date-day signal saved.',
      stalenessBucket: 'fresh',
      operatorHelpAvailable: true,
      safetyActive: false,
      safetyFlags: [],
      trustFlags: ['Date Stakes is already authorized for this match.'],
      bullets: [
        'A live plan reached the date-day window, so same-day clarity now matters more than more momentum.',
        'A member asked concierge for same-day help before the current plan can settle cleanly.',
        'Offer one calm same-day support path: confirm, adjust the time, or move into factual recovery without inflating pressure.',
        'Date Stakes is already authorized for this match.',
      ],
    });

    const buildMemberFollowThrough = () => {
      const matchFollowThrough = buildMatchFollowThrough();
      return {
        ...matchFollowThrough,
        trajectory:
          "Avery's clearest live follow-through sits with Jordan. A live plan reached the date-day window, so same-day clarity now matters more than more momentum.",
        focusMatchId: 'match-1',
        focusMatchLabel: 'Jordan',
        bullets: [
          'Jordan is the highest-attention live thread right now.',
          ...matchFollowThrough.bullets,
        ],
      };
    };

    const buildConciergeWorkspace = () => {
      const matchFollowThrough = buildMatchFollowThrough();
      const memberFollowThrough = buildMemberFollowThrough();
      const planResponseLoop = {
        status: 'needs_new_time',
        memberStates: [
          {
            memberId: 'member-1',
            memberName: 'Avery',
            status: 'plan_confirmed',
            viewedAt: '2026-03-16T11:32:00.000Z',
            intent: 'confirm_interest',
            respondedAt: '2026-03-16T11:34:00.000Z',
            needsResponse: false,
            needsRecovery: false,
          },
          {
            memberId: 'member-2',
            memberName: 'Jordan',
            status: 'needs_new_time',
            viewedAt: '2026-03-16T11:36:00.000Z',
            intent: 'need_different_time',
            respondedAt: '2026-03-16T11:40:00.000Z',
            needsResponse: false,
            needsRecovery: true,
          },
        ],
        waitingOnMemberIds: [],
        pendingViewMemberIds: [],
        readyToRespondMemberIds: [],
        needsNewTimeMemberIds: ['member-2'],
        notReadyMemberIds: [],
        helpRequestedMemberIds: [],
        confirmedMemberIds: ['member-1'],
        latestResponseAt: '2026-03-16T11:40:00.000Z',
        allConfirmed: false,
        needsRecovery: true,
      };
      const dayOfLoop = {
        status: 'needs_day_of_help',
        memberStates: [
          {
            memberId: 'member-1',
            memberName: 'Avery',
            status: 'all_set_for_plan',
            viewedAt: '2026-03-16T15:32:00.000Z',
            kind: 'still_on',
            signaledAt: '2026-03-16T15:33:00.000Z',
            feedbackSubmitted: false,
          },
          {
            memberId: 'member-2',
            memberName: 'Jordan',
            status: 'needs_day_of_help',
            viewedAt: '2026-03-16T15:34:00.000Z',
            kind: 'help_me',
            signaledAt: '2026-03-16T15:36:00.000Z',
            feedbackSubmitted: false,
          },
        ],
        waitingOnMemberIds: [],
        viewedMemberIds: ['member-1', 'member-2'],
        pendingSignalMemberIds: [],
        stillOnMemberIds: ['member-1'],
        runningLateMemberIds: [],
        needsNewTimeMemberIds: [],
        helpRequestedMemberIds: ['member-2'],
        noShowReportedMemberIds: [],
        latestSignalAt: '2026-03-16T15:36:00.000Z',
        allSet: false,
        needsRecovery: true,
      };
      const outcomeLoop = {
        status: 'interested_in_second_date',
        memberStates: [
          {
            memberId: 'member-1',
            memberName: 'Avery',
            status: 'interested_in_second_date',
            viewedAt: '2026-03-16T20:05:00.000Z',
            intent: 'happened_and_interested',
            respondedAt: '2026-03-16T20:08:00.000Z',
            needsResponse: false,
            needsRecovery: false,
            needsSafetyFollowUp: false,
          },
          {
            memberId: 'member-2',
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
        waitingOnMemberIds: ['member-2'],
        pendingViewMemberIds: ['member-2'],
        readyToRespondMemberIds: [],
        happenedMemberIds: ['member-1'],
        didNotHappenMemberIds: [],
        interestedMemberIds: ['member-1'],
        notSureMemberIds: [],
        gracefulCloseMemberIds: [],
        helpRequestedMemberIds: [],
        unsafeMemberIds: [],
        latestOutcomeAt: '2026-03-16T20:08:00.000Z',
        allResponded: false,
        needsRecovery: false,
        needsSafetyFollowUp: false,
      };
      const alignmentLoop = {
        status: 'awaiting_other_outcome',
        memberStates: [
          {
            memberId: 'member-1',
            memberName: 'Avery',
            status: 'interested_in_second_date',
            viewedAt: '2026-03-16T20:05:00.000Z',
            intent: 'happened_and_interested',
            respondedAt: '2026-03-16T20:08:00.000Z',
            needsResponse: false,
            needsRecovery: false,
            needsSafetyFollowUp: false,
          },
          {
            memberId: 'member-2',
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
        waitingOnMemberIds: ['member-2'],
        interestedMemberIds: ['member-1'],
        notSureMemberIds: [],
        gracefulCloseMemberIds: [],
        helpRequestedMemberIds: [],
        unsafeMemberIds: [],
        latestAlignmentAt: '2026-03-16T20:08:00.000Z',
        mutualSecondDateReady: false,
        oneSidedInterest: false,
        needsConciergeFollowUp: false,
        needsSafetyFollowUp: false,
      };
      const nextStepLoop = {
        status: 'keep_it_light_for_now',
        alignmentStatus: 'awaiting_other_outcome',
        memberStates: [
          {
            memberId: 'member-1',
            memberName: 'Avery',
            viewedAt: '2026-03-16T20:10:00.000Z',
            intent: 'i_want_more_chat_first',
            respondedAt: '2026-03-16T20:12:00.000Z',
            needsReview: false,
            canRespond: true,
            wantsSecondDateHelp: false,
            wantsMoreChatFirst: true,
            wantsToPause: false,
            wantsClosureHelp: false,
            wantsConciergeHelp: false,
          },
          {
            memberId: 'member-2',
            memberName: 'Jordan',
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
        ],
        viewedMemberIds: ['member-1'],
        waitingOnReviewMemberIds: ['member-2'],
        secondDateHelpMemberIds: [],
        keepLightMemberIds: ['member-1'],
        notReadyMemberIds: [],
        closureHelpMemberIds: [],
        conciergeHelpMemberIds: [],
        latestIntentAt: '2026-03-16T20:12:00.000Z',
        recommendsSecondDateAssist: false,
        recommendsClosureAssist: false,
        recommendsConciergeIntervention: false,
        recommendsPause: true,
      };
      const warmIntroLoop = buildWarmIntroLoop();
      const latestAction =
        conciergeActionMode === 'none'
          ? null
          : {
              id: 'action-1',
              targetType: 'match',
              targetId: 'match-1',
              actionType: 'match_plan_support',
              status: conciergeActionMode === 'updated' ? 'waiting_on_member' : 'needs_action',
              workflowStatus: null,
              audience: null,
              summary:
                conciergeActionMode === 'updated'
                  ? 'Waiting on Jordan to confirm the time window.'
                  : 'Confirm the coffee plan before day-of reminders.',
              body: 'Check that both members still agree on Oak Cliff and Thursday evening.',
              reasonTags: ['plan_pending', 'day_of_follow_through'],
              memberContent: null,
              draftText:
                conciergeActionMode === 'updated'
                  ? 'Quick check-in: does Thursday at 6 still work for both of you?'
                  : null,
              createdBy: 'admin-user-1',
              updatedBy: 'admin-user-1',
              assignedTo: 'admin-user-1',
              createdAt: '2026-03-16T11:30:00.000Z',
              updatedAt:
                conciergeActionMode === 'updated'
                  ? '2026-03-16T11:45:00.000Z'
                  : '2026-03-16T11:30:00.000Z',
              resolvedAt: null,
              closedAt: null,
              warmIntro: null,
              guidedNudge: null,
            };

      const matchHistory = [savedGuidedNudgeAction, savedWarmIntroAction, latestAction].filter(
        Boolean,
      );
      const matchTimeline = [
        ...(latestAction
          ? [
              {
                id: 'audit-1',
                actionId: 'action-1',
                actor: 'admin-user-1',
                eventType: 'concierge_action.create',
                targetType: 'match',
                targetId: 'match-1',
                status: 'needs_action',
                workflowStatus: null,
                summary: 'Confirm the coffee plan before day-of reminders.',
                notes: null,
                createdAt: '2026-03-16T11:30:00.000Z',
              },
              ...(conciergeActionMode === 'updated'
                ? [
                    {
                      id: 'audit-2',
                      actionId: 'action-1',
                      actor: 'admin-user-1',
                      eventType: 'concierge_action.update',
                      targetType: 'match',
                      targetId: 'match-1',
                      status: 'waiting_on_member',
                      workflowStatus: null,
                      summary: 'Waiting on Jordan to confirm the time window.',
                      notes: null,
                      createdAt: '2026-03-16T11:45:00.000Z',
                    },
                  ]
                : []),
            ]
          : []),
        ...(warmIntroLoop
          ? [
              {
                id: 'audit-warm-intro-viewed',
                actionId: warmIntroLoop.packetId,
                actor: 'member-2',
                eventType: 'concierge_intro.viewed',
                targetType: 'match',
                targetId: 'match-1',
                status: 'needs_action',
                workflowStatus: 'ready',
                summary: 'Jordan viewed the member-facing intro packet.',
                notes: null,
                createdAt: '2026-03-16T12:12:00.000Z',
              },
              ...(warmIntroLoop.status === 'intro_help_requested'
                ? [
                    {
                      id: 'audit-warm-intro-responded',
                      actionId: warmIntroLoop.packetId,
                      actor: 'member-2',
                      eventType: 'concierge_intro.help_requested',
                      targetType: 'match',
                      targetId: 'match-1',
                      status: 'needs_action',
                      workflowStatus: 'ready',
                      summary: 'Jordan asked concierge for help opening this match.',
                      notes: null,
                      createdAt: '2026-03-16T12:18:00.000Z',
                    },
                  ]
                : []),
            ]
          : []),
        {
          id: 'audit-plan-response-needs-new-time',
          actionId: 'plan-1',
          actor: 'member-2',
          eventType: 'plan.response_needs_new_time',
          targetType: 'match',
          targetId: 'match-1',
          status: 'waiting_on_member',
          workflowStatus: null,
          summary: 'Jordan asked for a different time for the current plan.',
          notes: null,
          createdAt: '2026-03-16T11:40:00.000Z',
        },
        {
          id: 'audit-next-step',
          actionId: 'plan-1',
          actor: 'member-1',
          eventType: 'next_step.keep_light_selected',
          targetType: 'match',
          targetId: 'match-1',
          status: 'waiting_on_member',
          workflowStatus: null,
          summary: 'Avery saved a keep-it-light next-step choice.',
          notes: null,
          createdAt: '2026-03-16T20:12:00.000Z',
        },
        ...(savedWarmIntroAction
          ? [
              {
                id: 'audit-warm-intro',
                actionId: savedWarmIntroAction.id,
                actor: 'admin-user-1',
                eventType: 'concierge_action.create',
                targetType: 'match',
                targetId: 'match-1',
                status: savedWarmIntroAction.status,
                workflowStatus: savedWarmIntroAction.workflowStatus,
                summary: savedWarmIntroAction.summary,
                notes: null,
                createdAt: savedWarmIntroAction.createdAt,
              },
            ]
          : []),
        ...(savedGuidedNudgeAction
          ? [
              {
                id: 'audit-guided-nudge',
                actionId: savedGuidedNudgeAction.id,
                actor: 'admin-user-1',
                eventType: 'concierge_action.create',
                targetType: 'match',
                targetId: 'match-1',
                status: savedGuidedNudgeAction.status,
                workflowStatus: savedGuidedNudgeAction.workflowStatus,
                summary: savedGuidedNudgeAction.summary,
                draftProvenance: savedGuidedNudgeAction.draftProvenance ?? null,
                notes: null,
                createdAt: savedGuidedNudgeAction.createdAt,
              },
            ]
          : []),
      ];

      return {
        generatedAt: '2026-03-16T12:06:00.000Z',
        viewerAdminId: 'admin-user-1',
        experiments: {
          queueStrategy: {
            userId: 'admin-user-1',
            userLabel: 'Operator',
            key: 'concierge_queue_strategy_v1',
            variant: 'follow_through_priority',
            memberVisible: false,
            copyFamily: 'follow_through',
            latestExposureSurface:
              'concierge_queue_strategy.exposed:admin_concierge_workspace:match:match-1',
            latestExposureAt: '2026-03-16T12:06:00.000Z',
            latestOutcomeType: 'concierge_queue_strategy.action_completed',
            latestOutcomeAt: '2026-03-16T12:18:00.000Z',
          },
        },
        selectedMemberId: 'member-1',
        selectedMatchId: 'match-1',
        queue: {
          coverage: {
            totalCandidateMatches: 24,
            scannedMatches: 24,
            returnedMatches: 1,
            returnedMembers: 1,
            scanLimit: 80,
            matchReturnLimit: 8,
            memberReturnLimit: 16,
            scanTruncated: false,
            returnTruncated: true,
          },
          bucketCounts: {
            needs_opener_help: 0,
            conversation_stalled: 0,
            plan_assist_ready: 0,
            plan_recovery: 0,
            date_day_attention: 2,
            outcome_follow_up: 0,
            second_date_follow_up: 0,
            graceful_close_follow_up: 0,
            safety_follow_up: 0,
            resolved: 0,
          },
          members: [
            {
              id: 'member-1',
              displayName: 'Avery',
              email: 'avery@example.com',
              city: 'Dallas',
              state: 'TX',
              membershipTier: 'MEMBER',
              verificationLabel: 'Phone + selfie verified',
              activeConversationCount: 1,
              pendingPlanCount: 1,
              cooledConversationCount: 0,
              relatedMatchId: 'match-1',
              warmIntroLoop,
              followThrough: memberFollowThrough,
              queueState: {
                bucket: 'date_day_attention',
                priority: 'high',
                reasonSummary: memberFollowThrough.reasonSummary,
                lastTouchedAt:
                  conciergeActionMode === 'none'
                    ? memberFollowThrough.lastMeaningfulAt
                    : (latestAction?.updatedAt ?? memberFollowThrough.lastMeaningfulAt),
                latestAction: latestAction
                  ? {
                      id: latestAction.id,
                      targetType: latestAction.targetType,
                      targetId: latestAction.targetId,
                      actionType: latestAction.actionType,
                      status: latestAction.status,
                      workflowStatus: latestAction.workflowStatus ?? null,
                      summary: latestAction.summary,
                      reasonTags: latestAction.reasonTags,
                      assignedTo: latestAction.assignedTo,
                      updatedAt: latestAction.updatedAt,
                    }
                  : null,
                actionCount: latestAction ? 1 : 0,
              },
            },
          ],
          matches: [
            {
              matchId: 'match-1',
              label: 'Avery + Jordan',
              status: 'chat_open',
              lastActivityAt: '2026-03-16T11:00:00.000Z',
              messageCount: 3,
              planStatus: 'confirmed',
              stakeStatus: 'authorized',
              warmIntroLoop,
              followThrough: matchFollowThrough,
              queueState: {
                bucket: 'date_day_attention',
                priority: 'high',
                reasonSummary: matchFollowThrough.reasonSummary,
                lastTouchedAt:
                  conciergeActionMode === 'none'
                    ? matchFollowThrough.lastMeaningfulAt
                    : (latestAction?.updatedAt ?? matchFollowThrough.lastMeaningfulAt),
                latestAction: latestAction
                  ? {
                      id: latestAction.id,
                      targetType: latestAction.targetType,
                      targetId: latestAction.targetId,
                      actionType: latestAction.actionType,
                      status: latestAction.status,
                      workflowStatus: latestAction.workflowStatus ?? null,
                      summary: latestAction.summary,
                      reasonTags: latestAction.reasonTags,
                      assignedTo: latestAction.assignedTo,
                      updatedAt: latestAction.updatedAt,
                    }
                  : null,
                actionCount: latestAction ? 1 : 0,
              },
            },
          ],
        },
        member: {
          member: {
            id: 'member-1',
            displayName: 'Avery',
            email: 'avery@example.com',
            city: 'Dallas',
            state: 'TX',
            bio: 'Warm communicator who likes direct plans.',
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
            profileReadinessPercent: 92,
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
            trustScore: 88,
            outcomeScore: 74,
            summaryBullets: ['Usually follows through once plans are explicit.'],
            behavior: {
              activeDays30: 8,
              chatsOpened30: 4,
              messagesSent30: 18,
              successfulDates90: 2,
              noShowOrFailedDates90: 0,
              reportsAgainst90: 0,
              outcomeScore: 74,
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
          followThrough: memberFollowThrough,
          nextBestActions: [
            {
              key: 'move_to_plan',
              title: 'Turn the warm conversation into a plan',
              detail: 'The thread is ready for a concrete next step.',
              conciergeMode: 'planner',
              ctaPath: '/dashboard/messages?tab=matches',
            },
          ],
          recentOutcomeHighlights: [
            {
              matchId: 'match-1',
              partnerName: 'Jordan',
              planStartsAt: '2026-03-15T18:00:00.000Z',
              submittedAt: '2026-03-15T22:00:00.000Z',
              followUpInterest: 'yes',
              connection: 4,
              logistics: 4,
              feltSafe: 5,
              notes: 'Easy follow-through.',
            },
          ],
          relatedMatches: [
            {
              matchId: 'match-1',
              partnerId: 'member-2',
              partnerName: 'Jordan',
              status: 'chat_open',
              lastActivityAt: '2026-03-16T11:00:00.000Z',
              introWindowClosed: false,
              unread: false,
              messageCount: 3,
              plan: {
                id: 'plan-1',
                status: 'confirmed',
                activity: 'Coffee',
                venue: 'Oak Cliff',
                startsAt: '2026-03-17T18:00:00.000Z',
                updatedAt: '2026-03-16T11:30:00.000Z',
                isPast: false,
                feedbacks: [],
                responseLoop: planResponseLoop,
                dayOfLoop,
                outcomeLoop,
                alignmentLoop,
                nextStepLoop,
              },
              dateStake: {
                id: 'stake-1',
                status: 'authorized',
                amountCents: 500,
                currency: 'USD',
                graceWindowHours: 4,
                ruleOutcome: null,
                authorizedAt: '2026-03-16T10:30:00.000Z',
                releasedAt: null,
                completedAt: null,
                createdAt: '2026-03-16T10:00:00.000Z',
                updatedAt: '2026-03-16T10:30:00.000Z',
              },
              warmIntroLoop,
              followThrough: matchFollowThrough,
            },
          ],
          warmIntroLoops: warmIntroLoop
            ? [
                {
                  matchId: 'match-1',
                  partnerName: 'Jordan',
                  label: warmIntroLoop.label,
                  summary: warmIntroLoop.summary,
                },
              ]
            : [],
          queueState: {
            bucket: 'date_day_attention',
            priority: 'high',
            reasonSummary: memberFollowThrough.reasonSummary,
            lastTouchedAt:
              conciergeActionMode === 'none'
                ? memberFollowThrough.lastMeaningfulAt
                : (latestAction?.updatedAt ?? memberFollowThrough.lastMeaningfulAt),
            latestAction: latestAction
              ? {
                  id: latestAction.id,
                  targetType: latestAction.targetType,
                  targetId: latestAction.targetId,
                  actionType: latestAction.actionType,
                  status: latestAction.status,
                  workflowStatus: latestAction.workflowStatus ?? null,
                  summary: latestAction.summary,
                  reasonTags: latestAction.reasonTags,
                  assignedTo: latestAction.assignedTo,
                  updatedAt: latestAction.updatedAt,
                }
              : null,
            actionCount: latestAction ? 1 : 0,
          },
        },
        match: {
          match: {
            matchId: 'match-1',
            status: 'chat_open',
            createdAt: '2026-03-14T10:00:00.000Z',
            chatOpenedAt: '2026-03-14T10:05:00.000Z',
            closesAt: null,
            introWindowClosed: false,
            lastActivityAt: '2026-03-16T11:00:00.000Z',
          },
          members: [
            {
              id: 'member-1',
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
              id: 'member-2',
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
              senderId: 'member-2',
              senderName: 'Jordan',
              text: 'Thursday works for me.',
              createdAt: '2026-03-16T11:00:00.000Z',
            },
          },
          plan: {
            id: 'plan-1',
            status: 'confirmed',
            activity: 'Coffee',
            venue: 'Oak Cliff',
            startsAt: '2026-03-17T18:00:00.000Z',
            updatedAt: '2026-03-16T11:30:00.000Z',
            isPast: false,
            feedbacks: [],
            responseLoop: planResponseLoop,
            dayOfLoop,
            outcomeLoop,
            alignmentLoop,
            nextStepLoop,
          },
          dateStake: {
            id: 'stake-1',
            status: 'authorized',
            amountCents: 500,
            currency: 'USD',
            graceWindowHours: 4,
            ruleOutcome: null,
            authorizedAt: '2026-03-16T10:30:00.000Z',
            releasedAt: null,
            completedAt: null,
            createdAt: '2026-03-16T10:00:00.000Z',
            updatedAt: '2026-03-16T10:30:00.000Z',
          },
          warmIntroLoop,
          chemistryInfluence: [
            {
              memberId: 'member-1',
              memberName: 'Avery',
              counterpartId: 'member-2',
              counterpartName: 'Jordan',
              eligible: true,
              applied: true,
              state: 'applied',
              reason: 'applied',
              confidenceBucket: 'high',
              boostBand: 'small',
            },
            {
              memberId: 'member-2',
              memberName: 'Jordan',
              counterpartId: 'member-1',
              counterpartName: 'Avery',
              eligible: true,
              applied: false,
              state: 'eligible',
              reason: 'control',
              confidenceBucket: null,
              boostBand: 'none',
            },
          ],
          followThrough: matchFollowThrough,
          experiments: [
            {
              userId: 'member-1',
              userLabel: 'Avery',
              key: 'warm_intro_guidance_v1',
              variant: 'affirming_bridge',
              memberVisible: true,
              copyFamily: 'affirming',
              latestExposureSurface:
                'intro_guidance.exposed:dashboard_messages_warm_intro:match:match-1',
              latestExposureAt: '2026-03-16T12:08:00.000Z',
              latestOutcomeType: 'intro_guidance.responded',
              latestOutcomeAt: '2026-03-16T12:18:00.000Z',
            },
            {
              userId: 'member-2',
              userLabel: 'Jordan',
              key: 'proposal_assist_v1',
              variant: 'specific_proposal',
              memberVisible: true,
              copyFamily: 'specific',
              latestExposureSurface:
                'proposal_assist.exposed:dashboard_matches_plan_readiness:match:match-1',
              latestExposureAt: '2026-03-16T12:09:00.000Z',
              latestOutcomeType: 'proposal_assist.plan_confirmed',
              latestOutcomeAt: '2026-03-16T12:19:00.000Z',
            },
            {
              userId: 'member-1',
              userLabel: 'Avery',
              key: 'chemistry_rerank_v1',
              variant: 'assist',
              memberVisible: false,
              copyFamily: 'bounded_assist',
              latestExposureSurface: 'chemistry_rerank.exposed:matches_curated_slate:match:match-1',
              latestExposureAt: '2026-03-16T12:10:00.000Z',
              latestOutcomeType: 'chemistry_rerank.applied',
              latestOutcomeAt: '2026-03-16T12:20:00.000Z',
            },
          ],
          safety: {
            pairReportCount: 0,
            openModerationCases: 0,
          },
          queueState: {
            bucket: 'date_day_attention',
            priority: 'high',
            reasonSummary: matchFollowThrough.reasonSummary,
            lastTouchedAt:
              conciergeActionMode === 'none'
                ? matchFollowThrough.lastMeaningfulAt
                : (latestAction?.updatedAt ?? matchFollowThrough.lastMeaningfulAt),
            latestAction: latestAction
              ? {
                  id: latestAction.id,
                  targetType: latestAction.targetType,
                  targetId: latestAction.targetId,
                  actionType: latestAction.actionType,
                  status: latestAction.status,
                  summary: latestAction.summary,
                  reasonTags: latestAction.reasonTags,
                  assignedTo: latestAction.assignedTo,
                  updatedAt: latestAction.updatedAt,
                }
              : null,
            actionCount: latestAction ? 1 : 0,
          },
        },
        actions: {
          member: {
            targetType: 'member',
            targetId: 'member-1',
            latestAction: null,
            activeAction: null,
            history: [],
            timeline: [],
          },
          match: {
            targetType: 'match',
            targetId: 'match-1',
            latestAction: latestAction,
            activeAction: latestAction,
            history: matchHistory as any,
            timeline: matchTimeline as any,
          },
        },
      };
    };
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/admin/match-ops/metrics')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                metrics: {
                  latest: {
                    date: '2026-03-16T00:00:00.000Z',
                    computedAt: '2026-03-16T12:00:00.000Z',
                    windowDays: 28,
                    verifiedActiveUsers: 42,
                    chatsOpened: 30,
                    matchesWithFirstMessage: 24,
                    dateStakeAuthorizations: 16,
                    successfulDates: 12,
                    noShowOrFailedDates: 3,
                    positiveFeedbackCount: 8,
                    hardNoFeedbackCount: 2,
                    successfulDatesPer100VerifiedActiveUsers: 28.57,
                  },
                  trend: [
                    {
                      date: '2026-03-16T00:00:00.000Z',
                      computedAt: '2026-03-16T12:00:00.000Z',
                      windowDays: 28,
                      verifiedActiveUsers: 42,
                      chatsOpened: 30,
                      matchesWithFirstMessage: 24,
                      dateStakeAuthorizations: 16,
                      successfulDates: 12,
                      noShowOrFailedDates: 3,
                      positiveFeedbackCount: 8,
                      hardNoFeedbackCount: 2,
                      successfulDatesPer100VerifiedActiveUsers: 28.57,
                    },
                  ],
                  derivedRates: {
                    chatOpenRatePer100VerifiedActiveUsers: 71.43,
                    firstMessageRate: 80,
                    successfulDateRate: 75,
                    noShowRate: 20,
                  },
                  alerts: [
                    {
                      key: 'chat_open_rate',
                      title: 'Chat open rate / 100 verified actives',
                      status: 'healthy',
                      value: 71.43,
                      unit: 'percent',
                      direction: 'below',
                      watchThreshold: 25,
                      alertThreshold: 10,
                      summary: 'Chat open rate / 100 verified actives is inside the healthy band.',
                    },
                    {
                      key: 'no_show_rate',
                      title: 'No-show rate',
                      status: 'watch',
                      value: 20,
                      unit: 'percent',
                      direction: 'above',
                      watchThreshold: 20,
                      alertThreshold: 35,
                      summary: 'No-show rate is above the watch threshold and needs attention.',
                    },
                  ],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }

        if (url.includes('/api/admin/experiments/match-ranking/rollout')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                key: 'match_ranker_v1',
                featureFlags: {
                  experimentsEnabled: true,
                  rcfaEnabled: true,
                  rcfaMatchRankingEnabled: false,
                  rcfaExplanationsEnabled: true,
                },
                canonicalBackend: {
                  service: 'apps/backend',
                  legacyService: 'packages/api',
                },
                experiment: {
                  id: 'exp-1',
                  key: 'match_ranker_v1',
                  active: true,
                  startAt: '2026-03-16T00:00:00.000Z',
                  endAt: null,
                  allocation: [
                    {
                      variant: 'control',
                      weight: 50,
                      baseVariant: 'control',
                      rcfaRankingEnabled: false,
                    },
                    {
                      variant: 'stability_rcfa',
                      weight: 50,
                      baseVariant: 'stability',
                      rcfaRankingEnabled: true,
                    },
                  ],
                },
                assignments: [{ variant: 'stability_rcfa', count: 1 }],
                exposures: [{ variant: 'stability_rcfa', count: 1 }],
                outcomes: [{ variant: 'stability_rcfa', type: 'successful_date', count: 1 }],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }

        if (url.includes('/api/admin/experiments/journey/readout')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                item: {
                  generatedAt: '2026-03-16T12:00:00.000Z',
                  featureEnabled: true,
                  totals: {
                    experiments: 5,
                    active: 4,
                    assignments: 28,
                    exposures: 19,
                    outcomes: 8,
                  },
                  items: [
                    {
                      key: 'warm_intro_guidance_v1',
                      active: true,
                      memberVisible: true,
                      assignmentUnit: 'user',
                      exposureEvent: 'intro_guidance.exposed',
                      exposureSurfaces: [
                        'dashboard_overview_warm_intro',
                        'dashboard_matches_warm_intro',
                        'dashboard_messages_warm_intro',
                      ],
                      outcomeTypes: [
                        'intro_guidance.viewed',
                        'intro_guidance.responded',
                        'intro_guidance.chat_started',
                      ],
                      experiment: {
                        id: 'exp-warm-1',
                        key: 'warm_intro_guidance_v1',
                        active: true,
                        startAt: '2026-03-16T00:00:00.000Z',
                        endAt: null,
                        variants: ['control', 'affirming_bridge', 'direct_open'],
                      },
                      variants: [
                        {
                          variant: 'control',
                          copyFamily: 'balanced',
                          assignments: 4,
                          exposures: 3,
                          outcomes: [
                            { type: 'intro_guidance.viewed', count: 2 },
                            { type: 'intro_guidance.responded', count: 1 },
                            { type: 'intro_guidance.chat_started', count: 1 },
                          ],
                        },
                        {
                          variant: 'affirming_bridge',
                          copyFamily: 'affirming',
                          assignments: 5,
                          exposures: 4,
                          outcomes: [
                            { type: 'intro_guidance.viewed', count: 2 },
                            { type: 'intro_guidance.responded', count: 1 },
                            { type: 'intro_guidance.chat_started', count: 1 },
                          ],
                        },
                      ],
                      latestExposure: {
                        variant: 'affirming_bridge',
                        surface: 'dashboard_matches_warm_intro',
                        createdAt: '2026-03-16T11:45:00.000Z',
                      },
                      latestOutcome: {
                        variant: 'affirming_bridge',
                        type: 'intro_guidance.chat_started',
                        createdAt: '2026-03-16T11:50:00.000Z',
                      },
                      totals: {
                        assignments: 9,
                        exposures: 7,
                        outcomes: 8,
                      },
                    },
                    {
                      key: 'concierge_queue_strategy_v1',
                      active: true,
                      memberVisible: false,
                      assignmentUnit: 'user',
                      exposureEvent: 'concierge_queue_strategy.exposed',
                      exposureSurfaces: ['admin_concierge_workspace'],
                      outcomeTypes: [
                        'concierge_queue_strategy.action_saved',
                        'concierge_queue_strategy.action_claimed',
                        'concierge_queue_strategy.action_completed',
                      ],
                      experiment: {
                        id: 'exp-queue-1',
                        key: 'concierge_queue_strategy_v1',
                        active: true,
                        startAt: '2026-03-16T00:00:00.000Z',
                        endAt: null,
                        variants: [
                          'control',
                          'intro_conversion_priority',
                          'follow_through_priority',
                        ],
                      },
                      variants: [
                        {
                          variant: 'follow_through_priority',
                          copyFamily: 'follow_through',
                          assignments: 3,
                          exposures: 3,
                          outcomes: [{ type: 'concierge_queue_strategy.action_saved', count: 1 }],
                        },
                      ],
                      latestExposure: {
                        variant: 'follow_through_priority',
                        surface: 'admin_concierge_workspace',
                        createdAt: '2026-03-16T11:40:00.000Z',
                      },
                      latestOutcome: {
                        variant: 'follow_through_priority',
                        type: 'concierge_queue_strategy.action_saved',
                        createdAt: '2026-03-16T11:55:00.000Z',
                      },
                      totals: {
                        assignments: 3,
                        exposures: 3,
                        outcomes: 1,
                      },
                    },
                  ],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }

        if (url.includes('/api/admin/experiments/chemistry-rerank/evaluation')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                item: {
                  key: 'chemistry_rerank_v1',
                  featureEnabled: true,
                  experiment: {
                    id: 'exp-chem-1',
                    key: 'chemistry_rerank_v1',
                    active: true,
                    startAt: '2026-03-16T00:00:00.000Z',
                    endAt: null,
                    variants: ['control', 'assist'],
                  },
                  tuning: {
                    topWindowSize: 6,
                    scoreDeltaWindow: 0.12,
                    staleAfterDays: 30,
                    minConfidenceForRerank: 0.55,
                    highConfidenceThreshold: 0.78,
                    smallBoostScoreThreshold: 0.62,
                    mediumBoostScoreThreshold: 0.82,
                    smallBoost: 0.04,
                    mediumBoost: 0.08,
                  },
                  slateSummary: {
                    totalSlates: 5,
                    totalCandidates: 18,
                    summarizedCandidates: 14,
                    missingCandidateSummaries: 4,
                    eligible: 6,
                    applied: 2,
                    suppressed: 4,
                    inactive: 8,
                    applicationRateWithinEligible: 33.33,
                    states: [
                      { key: 'inactive', count: 8, percentage: 57.14 },
                      { key: 'eligible', count: 4, percentage: 28.57 },
                      { key: 'applied', count: 2, percentage: 14.29 },
                    ],
                    reasons: [
                      { key: 'feature_disabled', count: 0, percentage: 0 },
                      { key: 'control', count: 2, percentage: 14.29 },
                      { key: 'not_available', count: 8, percentage: 57.14 },
                      { key: 'low_signal', count: 1, percentage: 7.14 },
                      { key: 'outside_window', count: 1, percentage: 7.14 },
                      { key: 'applied', count: 2, percentage: 14.29 },
                    ],
                    confidenceBuckets: [
                      { key: 'medium', count: 3, percentage: 21.43 },
                      { key: 'high', count: 2, percentage: 14.29 },
                      { key: 'not_surfaced', count: 9, percentage: 64.29 },
                    ],
                    boostBands: [
                      { key: 'none', count: 12, percentage: 85.71 },
                      { key: 'small', count: 1, percentage: 7.14 },
                      { key: 'medium', count: 1, percentage: 7.14 },
                    ],
                  },
                  variants: [
                    {
                      variant: 'control',
                      assignments: 11,
                      exposures: 7,
                      outcomes: [
                        { type: 'chemistry_rerank.applied', count: 0 },
                        { type: 'chemistry_rerank.match_opened', count: 2 },
                        { type: 'chemistry_rerank.chat_started', count: 1 },
                        { type: 'chemistry_rerank.plan_ready', count: 0 },
                        { type: 'chemistry_rerank.plan_confirmed', count: 0 },
                        { type: 'chemistry_rerank.follow_through_positive', count: 0 },
                      ],
                    },
                    {
                      variant: 'assist',
                      assignments: 10,
                      exposures: 8,
                      outcomes: [
                        { type: 'chemistry_rerank.applied', count: 2 },
                        { type: 'chemistry_rerank.match_opened', count: 4 },
                        { type: 'chemistry_rerank.chat_started', count: 3 },
                        { type: 'chemistry_rerank.plan_ready', count: 2 },
                        { type: 'chemistry_rerank.plan_confirmed', count: 1 },
                        { type: 'chemistry_rerank.follow_through_positive', count: 1 },
                      ],
                    },
                  ],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }

        if (url.includes('/api/admin/release/evidence')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                item: {
                  generatedAt: '2026-03-16T12:05:00.000Z',
                  latestSignoff: {
                    schemaVersion: 'phase_2_10',
                    reviewer: 'codex',
                    environmentLabel: 'staging',
                    environmentTag: 'staging-live',
                    commitSha: '4191981',
                    apiUrl: 'https://api.verami.app',
                    webUrl: 'https://intake.verami.app',
                    migrationVersion: '202604161200_phase2_9',
                    attestation: {
                      operatorName: 'ops-admin',
                      operatorRole: 'Launch operator',
                      approverName: 'launch-reviewer',
                      approverRole: 'Approver',
                      commitSha: '4191981',
                      apiUrlUsed: 'https://api.verami.app',
                      webUrlUsed: 'https://intake.verami.app',
                      startedAt: '2026-03-16T11:00:00.000Z',
                      endedAt: '2026-03-16T12:00:00.000Z',
                      correctUrlsConfirmed: true,
                      correctLaunchModeConfirmed: true,
                      goNoGoCriteriaAcknowledged: true,
                      expectedLaunchMode: 'invite_only_small_cohort',
                      observedLaunchMode: 'invite_only_small_cohort',
                      notes: 'Manual checks completed against staging.',
                      evidenceLinks: ['https://example.com/signoff'],
                    },
                    workerHealth: {
                      status: 'green',
                      notes: null,
                      lastHeartbeatAt: '2026-03-16T11:59:00.000Z',
                      lastProcessedJobAt: '2026-03-16T11:59:00.000Z',
                      backlogCount: 0,
                      failedCount: 0,
                    },
                    cronHealth: { status: 'green', notes: null, staleTaskCount: 0, taskCount: 2 },
                    protectedHealth: {
                      readinessStatus: 'green',
                      readinessRecommendation: 'pilot_go',
                      readinessReasons: [],
                      worker: {
                        status: 'green',
                        notes: null,
                        summary: 'Worker health is inside the healthy band.',
                        lastHeartbeatAt: '2026-03-16T11:59:00.000Z',
                        lastProcessedJobAt: '2026-03-16T11:59:00.000Z',
                        backlogCount: 0,
                        failedCount: 0,
                        oldestBacklogAgeMinutes: null,
                      },
                      cron: {
                        status: 'green',
                        notes: null,
                        summary: 'Cron health is healthy.',
                        tasks: [],
                      },
                    },
                    commands: [
                      {
                        name: 'npm run release:live:required',
                        status: 'passed',
                        output: 'pass',
                        required: true,
                      },
                      {
                        name: 'npm run release:smoke:live',
                        status: 'passed',
                        output: 'pass',
                        required: true,
                      },
                    ],
                    manualChecks: {
                      memberLoginLaunchGate: { status: 'passed', notes: null, evidenceLinks: [] },
                      inviteWaitlistPath: { status: 'passed', notes: null, evidenceLinks: [] },
                      verificationStatusSurface: {
                        status: 'passed',
                        notes: null,
                        evidenceLinks: [],
                      },
                      privacyExport: { status: 'passed', notes: null, evidenceLinks: [] },
                      privacyDeletion: {
                        status: 'passed',
                        notes: 'queued successfully',
                        evidenceLinks: [],
                      },
                      reportToModerationCase: { status: 'passed', notes: null, evidenceLinks: [] },
                      adminOpsVisibility: { status: 'passed', notes: null, evidenceLinks: [] },
                      workerCronHealthVisibility: {
                        status: 'passed',
                        notes: null,
                        evidenceLinks: [],
                      },
                      launchModeAuditTrail: { status: 'passed', notes: null, evidenceLinks: [] },
                    },
                    requiredDrills: {
                      totalRequired: 6,
                      completed: 6,
                      failed: 0,
                      missing: [],
                      stale: [],
                      items: [],
                    },
                    preflight: {
                      executedAt: '2026-03-16T10:55:00.000Z',
                      environmentTag: 'staging-live',
                      expectedLaunchMode: 'invite_only_small_cohort',
                      safeLiveTestingConfirmed: true,
                      safeDatabaseConfirmed: true,
                      requiredEnvironment: ['VERAMI_API_URL', 'RELEASE_SIGNOFF_ADMIN_TOKEN'],
                      warnings: [],
                      toolchain: {
                        requiredNode: '20.19.0',
                        requiredNpm: '10.x',
                        actualNode: '20.19.0',
                        actualNpm: '10.8.0',
                      },
                    },
                    recommendation: 'pilot_go',
                    summary: 'Ready for first cohort activation.',
                    liveEvidence: {
                      attestationSource: 'backend_capture',
                      attestationRecordedAt: '2026-03-16T11:31:00.000Z',
                      healthCaptureRecordedAt: '2026-03-16T11:32:00.000Z',
                      healthCaptureFreshUntil: '2026-03-16T11:52:00.000Z',
                      healthCaptureActor: 'admin-test',
                      healthCaptureEnvironmentTag: 'staging-live',
                      drillSource: 'backend_capture',
                      requiredDrillMaxAgeHours: 168,
                      bundleJsonPath: 'docs/release-signoff/2026-03-16-phase-2-9.json',
                    },
                    managedRunner: {
                      runnerType: 'managed',
                      environmentName: 'pilot-live-signoff',
                      workflowName: 'Release Go/No-Go',
                      workflowRunId: '501',
                      workflowRunAttempt: '1',
                      workflowRunUrl: 'https://github.com/example/verami/actions/runs/501',
                    },
                    releaseMetadata: {
                      releaseSha: '4191981',
                      environmentLabel: 'staging',
                      expectedLaunchMode: 'invite_only_small_cohort',
                      workflowRunId: '501',
                      workflowRunUrl: 'https://github.com/example/verami/actions/runs/501',
                      operatorName: 'ops-admin',
                      approverName: 'launch-reviewer',
                      recordedAt: '2026-03-16T12:00:00.000Z',
                      dryRun: true,
                      source: 'managed_runner',
                    },
                    authoritativeOutcome: 'awaiting_operator_dispatch',
                    recordedAt: '2026-03-16T12:00:00.000Z',
                  },
                  latestAttestation: {
                    schemaVersion: 'phase_2_10_attestation',
                    environmentLabel: 'staging',
                    environmentTag: 'staging-live',
                    recordedAt: '2026-03-16T11:31:00.000Z',
                    attestation: {
                      operatorName: 'ops-admin',
                      operatorRole: 'Launch operator',
                      approverName: 'launch-reviewer',
                      approverRole: 'Approver',
                      commitSha: '4191981',
                      apiUrlUsed: 'https://api.verami.app',
                      webUrlUsed: 'https://intake.verami.app',
                      startedAt: '2026-03-16T11:00:00.000Z',
                      endedAt: '2026-03-16T12:00:00.000Z',
                      correctUrlsConfirmed: true,
                      correctLaunchModeConfirmed: true,
                      goNoGoCriteriaAcknowledged: true,
                      expectedLaunchMode: 'invite_only_small_cohort',
                      observedLaunchMode: 'invite_only_small_cohort',
                      notes: 'Manual checks completed against staging.',
                      evidenceLinks: ['https://example.com/signoff'],
                    },
                    manualChecks: {
                      memberLoginLaunchGate: { status: 'passed', notes: null, evidenceLinks: [] },
                      inviteWaitlistPath: { status: 'passed', notes: null, evidenceLinks: [] },
                      verificationStatusSurface: {
                        status: 'passed',
                        notes: null,
                        evidenceLinks: [],
                      },
                      privacyExport: { status: 'passed', notes: null, evidenceLinks: [] },
                      privacyDeletion: { status: 'passed', notes: null, evidenceLinks: [] },
                      reportToModerationCase: { status: 'passed', notes: null, evidenceLinks: [] },
                      adminOpsVisibility: { status: 'passed', notes: null, evidenceLinks: [] },
                      workerCronHealthVisibility: {
                        status: 'passed',
                        notes: null,
                        evidenceLinks: [],
                      },
                      launchModeAuditTrail: { status: 'passed', notes: null, evidenceLinks: [] },
                    },
                    releaseMetadata: {
                      releaseSha: '4191981',
                      environmentLabel: 'staging',
                      expectedLaunchMode: 'invite_only_small_cohort',
                      workflowRunId: '501',
                      workflowRunUrl: 'https://github.com/example/verami/actions/runs/501',
                      operatorName: 'ops-admin',
                      approverName: 'launch-reviewer',
                      recordedAt: '2026-03-16T11:31:00.000Z',
                      dryRun: true,
                      source: 'managed_runner',
                    },
                  },
                  latestHealthCapture: {
                    schemaVersion: 'phase_2_10_health_capture',
                    environmentLabel: 'staging',
                    environmentTag: 'staging-live',
                    regionKey: 'dfw',
                    capturedAt: '2026-03-16T11:32:00.000Z',
                    freshnessWindowMinutes: 20,
                    backendHealth: {
                      ok: true,
                      service: 'duet-backend',
                      readiness: true,
                      commitSha: '4191981',
                      checkedAt: '2026-03-16T11:32:00.000Z',
                    },
                    protectedHealth: {
                      readinessStatus: 'green',
                      readinessRecommendation: 'pilot_go',
                      readinessReasons: [],
                      worker: {
                        status: 'green',
                        notes: null,
                        summary: 'Worker health is inside the healthy band.',
                        lastHeartbeatAt: '2026-03-16T11:59:00.000Z',
                        lastProcessedJobAt: '2026-03-16T11:59:00.000Z',
                        backlogCount: 0,
                        failedCount: 0,
                        oldestBacklogAgeMinutes: null,
                      },
                      cron: {
                        status: 'green',
                        notes: null,
                        summary: 'Cron health is healthy.',
                        tasks: [],
                      },
                    },
                    pilotReadiness: {
                      status: 'green',
                      recommendation: 'pilot_go',
                      reasons: [],
                      effectiveMode: 'invite_only_small_cohort',
                      effectiveLabel: 'Invite only · small cohort',
                      workerStatus: 'healthy',
                      cronStatus: 'healthy',
                      workerBacklogCount: 0,
                      cronTaskCount: 2,
                      moderationOpenCases: 7,
                      reportsEscalated24h: 1,
                      privacyBacklogCount: 4,
                      watchWindow: 'day_0',
                      freezeRecommended: false,
                    },
                    notes: null,
                    releaseMetadata: {
                      releaseSha: '4191981',
                      environmentLabel: 'staging',
                      expectedLaunchMode: 'invite_only_small_cohort',
                      workflowRunId: '501',
                      workflowRunUrl: 'https://github.com/example/verami/actions/runs/501',
                      operatorName: 'ops-admin',
                      approverName: 'launch-reviewer',
                      recordedAt: '2026-03-16T11:32:00.000Z',
                      dryRun: true,
                      source: 'managed_runner',
                    },
                  },
                  drillSummary: {
                    totalRequired: 6,
                    completed: 6,
                    failed: 0,
                    missing: [],
                    stale: [],
                    items: [
                      {
                        drillKey: 'report_spike',
                        status: 'completed',
                        environmentLabel: 'staging',
                        environmentTag: 'staging-live',
                        commitSha: '4191981',
                        operatorName: 'ops-admin',
                        reviewerName: 'launch-reviewer',
                        startedAt: '2026-03-16T11:35:00.000Z',
                        completedAt: '2026-03-16T11:40:00.000Z',
                        triggerMethod: 'seeded spike',
                        observedState: 'Queue depth increased',
                        actionTaken: 'opened moderation queue and raised staffing',
                        recoveryConfirmed: 'queue returned to healthy',
                        evidenceLinks: ['https://example.com/drill/report-spike'],
                        followUpNotes: null,
                        recordedAt: '2026-03-16T11:40:00.000Z',
                      },
                    ],
                  },
                  latestActivation: {
                    schemaVersion: 'phase_2_10_cohort_event',
                    eventType: 'activation',
                    environmentLabel: 'staging',
                    regionKey: 'dfw',
                    effectiveModeBefore: 'waitlist_only',
                    effectiveModeAfter: 'invite_only_small_cohort',
                    cohortSizeCap: 25,
                    confirmationToken: 'ACTIVATE FIRST COHORT DFW',
                    reason: 'Launch coverage staffed.',
                    linkedSignoffCommitSha: '4191981',
                    linkedSignoffRecordedAt: '2026-03-16T12:00:00.000Z',
                    linkedHealthCaptureAt: '2026-03-16T11:32:00.000Z',
                    recordedAt: '2026-03-16T11:45:00.000Z',
                    releaseMetadata: {
                      releaseSha: '4191981',
                      environmentLabel: 'staging',
                      expectedLaunchMode: 'invite_only_small_cohort',
                      workflowRunId: '501',
                      workflowRunUrl: 'https://github.com/example/verami/actions/runs/501',
                      operatorName: 'ops-admin',
                      approverName: 'launch-reviewer',
                      recordedAt: '2026-03-16T11:45:00.000Z',
                      dryRun: true,
                      source: 'managed_runner',
                    },
                  },
                  latestFreeze: null,
                  launchPosture: {
                    status: 'awaiting_operator_dispatch',
                    reason: 'Managed dry-run is complete and waiting for protected live dispatch.',
                    commitSha: '4191981',
                    environmentLabel: 'staging',
                    environmentTag: 'staging-live',
                    expectedLaunchMode: 'invite_only_small_cohort',
                    latestRecordedAt: '2026-03-16T12:00:00.000Z',
                    eligibleForActivation: false,
                    authoritativeOutcome: 'awaiting_operator_dispatch',
                    dryRun: true,
                    source: 'managed_runner',
                    workflowRunUrl: 'https://github.com/example/verami/actions/runs/501',
                  },
                  activationGate: {
                    allowed: false,
                    blockers: ['Latest signoff is awaiting operator dispatch.'],
                    staleAfterHours: 24,
                    healthFreshnessMinutes: 20,
                    requiredDrillMaxAgeHours: 168,
                    latestSignoff: null,
                    latestHealthCapture: null,
                    drillSummary: {
                      totalRequired: 6,
                      completed: 6,
                      failed: 0,
                      missing: [],
                      stale: [],
                      items: [],
                    },
                  },
                  decisionSummaryMarkdown:
                    '# Release Decision Summary\n\n- Authoritative outcome: awaiting_operator_dispatch\n',
                  blockerLedger: ['Latest signoff is awaiting operator dispatch.'],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }

        if (url.includes('/api/admin/concierge/actions') && init?.method === 'POST') {
          const payload = init.body ? JSON.parse(String(init.body)) : {};
          if (payload.actionType === 'warm_intro_packet') {
            savedWarmIntroAction = buildWarmIntroAction(payload);
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  ok: true,
                  item: savedWarmIntroAction,
                }),
                { status: 201, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }
          if (payload.actionType === 'guided_nudge') {
            savedGuidedNudgeAction = buildGuidedNudgeAction(payload);
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  ok: true,
                  item: savedGuidedNudgeAction,
                }),
                { status: 201, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }
          conciergeActionMode = 'created';
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                item: buildConciergeWorkspace().actions.match.latestAction,
              }),
              { status: 201, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }

        if (url.includes('/api/admin/concierge/actions/') && init?.method === 'PATCH') {
          const payload = init.body ? JSON.parse(String(init.body)) : {};
          if (savedWarmIntroAction && url.includes(String(savedWarmIntroAction.id))) {
            savedWarmIntroAction = buildWarmIntroAction(payload, savedWarmIntroAction);
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  ok: true,
                  item: savedWarmIntroAction,
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }
          if (savedGuidedNudgeAction && url.includes(String(savedGuidedNudgeAction.id))) {
            savedGuidedNudgeAction = buildGuidedNudgeAction(payload, savedGuidedNudgeAction);
            return Promise.resolve(
              new Response(
                JSON.stringify({
                  ok: true,
                  item: savedGuidedNudgeAction,
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
              ),
            );
          }
          conciergeActionMode = 'updated';
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                item: buildConciergeWorkspace().actions.match.latestAction,
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }

        if (url.includes('/api/admin/concierge/workspace')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                workspace: buildConciergeWorkspace(),
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }

        if (url.includes('/api/admin/pilot/health')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                item: {
                  generatedAt: '2026-03-16T12:00:00.000Z',
                  readiness: {
                    status: 'yellow',
                    recommendation: 'pilot_go_with_restrictions',
                    reasons: ['Latest signoff requires rollout restrictions.'],
                  },
                  region: {
                    regionKey: 'dfw',
                    name: 'Dallas-Fort Worth',
                    mode: 'INVITE_ONLY',
                    regionEnabled: true,
                    admitsPaused: false,
                    invitesPaused: false,
                    newMemberDailyCap: 25,
                    activeMemberCap: 250,
                    fallbackMessage: 'Pilot access is limited while we pace admissions.',
                    effectiveMode: 'invite_only_small_cohort',
                    effectiveLabel: 'Invite only · small cohort',
                  },
                  launch: {
                    effectiveMode: 'invite_only_small_cohort',
                    effectiveLabel: 'Invite only · small cohort',
                    admissionsOpen: true,
                    invitesOpen: true,
                    reasons: ['Invite issuance is controlled through a cohort cap.'],
                    recentChanges: [
                      {
                        id: 'audit-1',
                        actor: 'ops-admin',
                        action: 'launch.controls.update',
                        createdAt: '2026-03-16T11:30:00.000Z',
                        rawMode: 'INVITE_ONLY',
                        effectiveMode: 'invite_only_small_cohort',
                        effectiveLabel: 'Invite only · small cohort',
                        notes: 'preset=invite_only_small_cohort',
                      },
                    ],
                    suggestedPresets: [],
                  },
                  kpis: {
                    last24h: {
                      invitesSent: 6,
                      invitesRedeemed: 3,
                      waitlistEntries: 5,
                      onboardingStarts: 4,
                      onboardingCompleted: 3,
                      onboardingCompletionRate: 75,
                      verificationStarts: 3,
                      verificationCompleted: 2,
                      verificationStartRate: 75,
                      verificationCompletionRate: 66.67,
                      reportsCreated: 2,
                      reportsEscalated: 1,
                      privacyExportRequests: 1,
                      deletionRequests: 0,
                    },
                    last7d: {
                      invitesSent: 18,
                      invitesRedeemed: 9,
                      waitlistEntries: 24,
                      onboardingStarts: 12,
                      onboardingCompleted: 8,
                      onboardingCompletionRate: 66.67,
                      verificationStarts: 10,
                      verificationCompleted: 7,
                      verificationStartRate: 83.33,
                      verificationCompletionRate: 70,
                      reportsCreated: 9,
                      reportsEscalated: 4,
                      privacyExportRequests: 3,
                      deletionRequests: 2,
                    },
                  },
                  waitlist: {
                    total: 120,
                    last24h: 5,
                    last7d: 24,
                  },
                  invites: {
                    created: 80,
                    redeemed: 36,
                    active: 18,
                    last24h: 6,
                    last7d: 18,
                    redeemedLast24h: 3,
                    redeemedLast7d: 9,
                  },
                  members: {
                    usersInScope: 58,
                    active: 34,
                    newToday: 4,
                    onboardingStarts24h: 4,
                    onboardingStarts7d: 12,
                  },
                  verificationFunnel: {
                    intakeComplete: 52,
                    phoneVerified: 40,
                    selfieApproved: 36,
                    rcfaCompleted: 28,
                    matchable: 34,
                    verificationStarts24h: 3,
                    verificationStarts7d: 10,
                    verificationCompleted24h: 2,
                    verificationCompleted7d: 7,
                  },
                  trust: [
                    {
                      key: 'phone_verification',
                      label: 'Phone verification',
                      mode: 'vendor_backed',
                      providerConfigured: true,
                      providerName: 'twilio_verify',
                      memberClaim: 'Phone is confirmed with a one-time verification code.',
                      health: 'healthy',
                      disabledReason: null,
                      lastHealthCheckAt: '2026-03-16T11:55:00.000Z',
                    },
                    {
                      key: 'chemistry',
                      label: 'Chemistry signals',
                      mode: 'internal_eval_only',
                      providerConfigured: true,
                      providerName: 'internal_chemistry_model_v2',
                      memberClaim:
                        'Chemistry cues are experimental profile signals and not a verification result.',
                      health: 'healthy',
                      disabledReason: null,
                      lastHealthCheckAt: '2026-03-16T11:55:00.000Z',
                    },
                  ],
                  trustSummary: {
                    manualReviewOnly: 1,
                    degraded: 0,
                    disabled: 0,
                  },
                  moderation: {
                    openCases: 7,
                    urgentCases: 2,
                    casesLast7d: 11,
                    reportsLast7d: 9,
                    reportsEscalated24h: 1,
                    reportsEscalated7d: 4,
                    medianOpenCaseAgeHours: 6,
                    slaBreaches: 0,
                    severityMix: {
                      low: 3,
                      medium: 2,
                      high: 1,
                      critical: 1,
                    },
                  },
                  concierge: {
                    threads: 14,
                    backlogThreads: 3,
                    userMessages24h: 19,
                    assistantMessages24h: 18,
                    fallbackResponses24h: 4,
                    modelResponses24h: 14,
                    averageLatencyMs24h: 860,
                  },
                  stakes: {
                    activeIntents: 5,
                    releasedBothLast7d: 6,
                    failedLast7d: 2,
                  },
                  privacy: {
                    dueCounts: {
                      chemistryPhotosDue: 3,
                      faceCheckMediaDue: 1,
                      selfieSessionsDue: 2,
                      exportsDue: 1,
                      pendingDeletionRequests: 2,
                      blockedDeletionRequests: 1,
                      readyExports: 4,
                    },
                    backlog: {
                      oldestPendingDeletionAgeHours: 18,
                      oldestReadyExportAgeHours: 6,
                    },
                    latestJobs: {
                      purge: { status: 'SUCCEEDED', completedAt: '2026-03-16T11:45:00.000Z' },
                      accountDeletion: {
                        status: 'SUCCEEDED',
                        completedAt: '2026-03-16T11:40:00.000Z',
                      },
                    },
                  },
                  operations: {
                    worker: {
                      enabled: true,
                      status: 'healthy',
                      summary: 'Worker health is inside the healthy band.',
                      reasons: [],
                      unpublishedCount: 0,
                      failedCount: 0,
                      oldestUnpublishedAgeMinutes: null,
                      lastHeartbeatAt: '2026-03-16T11:59:00.000Z',
                      lastProcessedJobAt: '2026-03-16T11:59:00.000Z',
                      latestPublishedAt: '2026-03-16T11:59:00.000Z',
                      latestAttemptAt: '2026-03-16T11:59:00.000Z',
                    },
                    cron: {
                      status: 'watch',
                      summary: 'Cron health needs attention.',
                      reasons: ['Sensitive artifact purge is aging or building backlog.'],
                      tasks: [
                        {
                          key: 'pilot_kpi_refresh',
                          label: 'Pilot KPI refresh',
                          status: 'healthy',
                          lastSuccessAt: '2026-03-16T10:00:00.000Z',
                          lastAttemptAt: '2026-03-16T10:00:00.000Z',
                          backlogCount: 0,
                          errorCount: 0,
                          staleMinutes: 120,
                          summary: 'Pilot KPI refresh is fresh.',
                        },
                        {
                          key: 'sensitive_artifact_purge',
                          label: 'Sensitive artifact purge',
                          status: 'watch',
                          lastSuccessAt: '2026-03-16T09:00:00.000Z',
                          lastAttemptAt: '2026-03-16T11:45:00.000Z',
                          backlogCount: 6,
                          errorCount: 0,
                          staleMinutes: 180,
                          summary: 'Sensitive artifact purge is aging or building backlog.',
                        },
                      ],
                    },
                    smoke: {
                      status: 'yellow',
                      latest: {
                        schemaVersion: 'phase_2_6',
                        reviewer: 'codex',
                        environmentLabel: 'staging',
                        commitSha: '4191981',
                        apiUrl: 'https://api.verami.app',
                        webUrl: 'https://intake.verami.app',
                        migrationVersion: '202604151200_phase2',
                        attestation: {
                          operatorName: 'ops-admin',
                          approverName: 'launch-reviewer',
                          startedAt: '2026-03-16T11:00:00.000Z',
                          endedAt: '2026-03-16T12:00:00.000Z',
                          correctUrlsConfirmed: true,
                          correctLaunchModeConfirmed: true,
                          expectedLaunchMode: 'invite_only_small_cohort',
                          observedLaunchMode: 'invite_only_small_cohort',
                          notes: 'Manual checks completed against staging.',
                          evidenceLinks: ['https://example.com/signoff'],
                        },
                        workerHealth: {
                          status: 'green',
                          notes: null,
                          lastHeartbeatAt: '2026-03-16T11:59:00.000Z',
                          lastProcessedJobAt: '2026-03-16T11:59:00.000Z',
                          backlogCount: 0,
                          failedCount: 0,
                        },
                        cronHealth: {
                          status: 'yellow',
                          notes: 'purge backlog clearing',
                          staleTaskCount: 1,
                          taskCount: 2,
                        },
                        protectedHealth: {
                          readinessStatus: 'yellow',
                          readinessRecommendation: 'pilot_go_with_restrictions',
                          readinessReasons: ['Purge backlog is still clearing.'],
                          worker: {
                            status: 'green',
                            notes: null,
                            summary: 'Worker health is inside the healthy band.',
                            lastHeartbeatAt: '2026-03-16T11:59:00.000Z',
                            lastProcessedJobAt: '2026-03-16T11:59:00.000Z',
                            backlogCount: 0,
                            failedCount: 0,
                            oldestBacklogAgeMinutes: null,
                          },
                          cron: {
                            status: 'yellow',
                            notes: 'purge backlog clearing',
                            summary: 'Cron health needs attention.',
                            tasks: [
                              {
                                key: 'pilot_kpi_refresh',
                                label: 'Pilot KPI refresh',
                                status: 'green',
                                lastSuccessAt: '2026-03-16T10:00:00.000Z',
                                lastAttemptAt: '2026-03-16T10:00:00.000Z',
                                backlogCount: 0,
                                errorCount: 0,
                                staleMinutes: 120,
                                summary: 'Pilot KPI refresh is fresh.',
                              },
                            ],
                          },
                        },
                        commands: [
                          {
                            name: 'npm run release:live:required',
                            status: 'passed',
                            output: 'pass',
                            required: true,
                          },
                          {
                            name: 'npm run release:smoke:live',
                            status: 'passed',
                            output: 'pass',
                            required: true,
                          },
                          {
                            name: 'npm run release:smoke:live-ui',
                            status: 'passed',
                            output: 'pass',
                            required: true,
                          },
                        ],
                        manualChecks: {
                          memberLoginLaunchGate: {
                            status: 'passed',
                            notes: null,
                            evidenceLinks: [],
                          },
                          inviteWaitlistPath: { status: 'passed', notes: null, evidenceLinks: [] },
                          verificationStatusSurface: {
                            status: 'passed',
                            notes: null,
                            evidenceLinks: [],
                          },
                          privacyExport: { status: 'passed', notes: null, evidenceLinks: [] },
                          privacyDeletion: {
                            status: 'passed',
                            notes: 'queued successfully',
                            evidenceLinks: [],
                          },
                          reportToModerationCase: {
                            status: 'passed',
                            notes: null,
                            evidenceLinks: [],
                          },
                          adminOpsVisibility: { status: 'passed', notes: null, evidenceLinks: [] },
                          workerCronHealthVisibility: {
                            status: 'passed',
                            notes: null,
                            evidenceLinks: [],
                          },
                          launchModeAuditTrail: {
                            status: 'passed',
                            notes: null,
                            evidenceLinks: [],
                          },
                        },
                        requiredDrills: {
                          totalRequired: 6,
                          completed: 6,
                          failed: 0,
                          missing: [],
                          items: [
                            {
                              drillKey: 'report_spike',
                              status: 'completed',
                              environmentLabel: 'staging',
                              operatorName: 'ops-admin',
                              reviewerName: 'launch-reviewer',
                              triggerMethod: 'seeded spike',
                              observedState: 'Queue depth increased',
                              actionTaken: 'opened moderation queue and raised staffing',
                              recoveryConfirmed: 'queue returned to healthy',
                              evidenceLinks: ['https://example.com/drill/report-spike'],
                              followUpNotes: null,
                              recordedAt: '2026-03-16T11:40:00.000Z',
                            },
                          ],
                        },
                        preflight: {
                          executedAt: '2026-03-16T10:55:00.000Z',
                          environmentTag: 'staging-live',
                          expectedLaunchMode: 'invite_only_small_cohort',
                          safeLiveTestingConfirmed: true,
                          safeDatabaseConfirmed: true,
                          requiredEnvironment: ['VERAMI_API_URL', 'RELEASE_SIGNOFF_ADMIN_TOKEN'],
                          warnings: [],
                        },
                        recommendation: 'pilot_go_with_restrictions',
                        summary: 'Maintain invite-only cohort while purge backlog clears.',
                        releaseMetadata: {
                          releaseSha: '4191981',
                          environmentLabel: 'staging',
                          expectedLaunchMode: 'invite_only_small_cohort',
                          workflowRunId: '501',
                          workflowRunUrl: 'https://github.com/example/verami/actions/runs/501',
                          operatorName: 'ops-admin',
                          approverName: 'launch-reviewer',
                          recordedAt: '2026-03-16T12:00:00.000Z',
                          dryRun: true,
                          source: 'managed_runner',
                        },
                        authoritativeOutcome: 'awaiting_operator_dispatch',
                        recordedAt: '2026-03-16T12:00:00.000Z',
                      },
                    },
                  },
                  cohort: {
                    currentTargetSize: 25,
                    maxBatchInvites: 25,
                    activationGate: {
                      allowed: true,
                      blockers: [],
                      staleAfterHours: 24,
                      latestSignoff: null,
                      drillSummary: {
                        totalRequired: 6,
                        completed: 6,
                        failed: 0,
                        missing: [],
                        items: [
                          {
                            drillKey: 'report_spike',
                            status: 'completed',
                            environmentLabel: 'staging',
                            operatorName: 'ops-admin',
                            reviewerName: 'launch-reviewer',
                            triggerMethod: 'seeded spike',
                            observedState: 'Queue depth increased',
                            actionTaken: 'opened moderation queue and raised staffing',
                            recoveryConfirmed: 'queue returned to healthy',
                            evidenceLinks: ['https://example.com/drill/report-spike'],
                            followUpNotes: null,
                            recordedAt: '2026-03-16T11:40:00.000Z',
                          },
                        ],
                      },
                    },
                    recentBatches: [
                      {
                        id: 'campaign-1',
                        name: 'DFW Cohort Batch 1',
                        source: 'manual',
                        createdAt: '2026-03-16T11:35:00.000Z',
                        expiresAt: null,
                        maxUses: 25,
                        redeemedCount: 9,
                        activeCount: 1,
                        createdByAdminId: 'ops-admin',
                      },
                    ],
                  },
                  watchMode: {
                    activationStartedAt: '2026-03-16T11:30:00.000Z',
                    currentWindow: 'day_0',
                    freezeRecommended: false,
                    ownerFields: {
                      launchOwner: 'ops-admin',
                      moderationOwner: 'trust-lead',
                      privacyOwner: 'privacy-lead',
                    },
                    abortThresholds: [
                      {
                        key: 'worker_backlog',
                        title: 'Worker backlog',
                        status: 'healthy',
                        value: 0,
                        threshold: 10,
                        summary: 'Worker backlog is inside the healthy band.',
                      },
                    ],
                  },
                  alerts: [
                    {
                      key: 'report_spike',
                      title: 'Reports in last 7 days',
                      status: 'watch',
                      value: 9,
                      threshold: 10,
                      summary: 'Reports in last 7 days is above the watch threshold.',
                    },
                  ],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          );
        }

        return Promise.resolve(
          new Response(JSON.stringify({ items: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders match operating metrics alongside existing ops cards', async () => {
    renderOpsPage();

    expect(await screen.findByText('Match operating system')).toBeInTheDocument();
    expect(screen.getByText('Release evidence controls')).toBeInTheDocument();
    expect(screen.getByText('Launch readiness')).toBeInTheDocument();
    expect(screen.getByText('Release signoff and background jobs')).toBeInTheDocument();
    expect(screen.getByText('Cohort activation and drills')).toBeInTheDocument();
    expect(screen.getByText('72-hour watch mode')).toBeInTheDocument();
    expect(screen.getByText('Launch control audit')).toBeInTheDocument();
    expect(screen.getByText('Pilot KPIs')).toBeInTheDocument();
    expect(screen.getByText('Trust registry')).toBeInTheDocument();
    expect(screen.getByText('Verification, moderation, and concierge')).toBeInTheDocument();
    expect(screen.getByText('Dallas-Fort Worth')).toBeInTheDocument();
    expect(
      screen.getByText('pilot go with restrictions · Invite only · small cohort'),
    ).toBeInTheDocument();
    expect(screen.getByText('Phone verification')).toBeInTheDocument();
    expect(screen.getAllByText('Worker backlog').length).toBeGreaterThan(0);
    expect(screen.getByText('Ranking rollout')).toBeInTheDocument();
    expect(screen.getByText('Journey experiment readout')).toBeInTheDocument();
    expect(screen.getByText('Registered experiments')).toBeInTheDocument();
    expect(screen.getByText('Warm intro guidance')).toBeInTheDocument();
    expect(screen.getByText('Operator-only treatment')).toBeInTheDocument();
    expect(
      screen.getByText('Outcome intro guidance · chat started · affirming bridge'),
    ).toBeInTheDocument();
    expect(screen.getByText('Chemistry rerank evaluation')).toBeInTheDocument();
    expect(screen.getByText('Canonical backend')).toBeInTheDocument();
    expect(screen.getByText('stability_rcfa')).toBeInTheDocument();
    expect(screen.getByText('chemistry_rerank_v1')).toBeInTheDocument();
    expect(screen.getByText('Safe reason breakdown')).toBeInTheDocument();
    expect(screen.getByText('Confidence bucket breakdown')).toBeInTheDocument();
    expect(screen.getByText('Boost-band breakdown')).toBeInTheDocument();
    expect(screen.getByText('Control held baseline order')).toBeInTheDocument();
    expect(screen.getAllByText('Bounded assist applied').length).toBeGreaterThan(0);
    expect(screen.getByText('Inactive / no signal')).toBeInTheDocument();
    expect(screen.getByText('33.33%')).toBeInTheDocument();
    expect(screen.getByText('Launch posture')).toBeInTheDocument();
    expect(screen.getByText(/Managed runner managed/i)).toBeInTheDocument();
    expect(
      screen.getAllByText(/Authoritative outcome awaiting operator dispatch/i).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText(/Attestation commit 4191981/i)).toBeInTheDocument();
    expect(screen.getByText(/Protected health snapshot/i)).toBeInTheDocument();
    expect(screen.getByText('Successful dates / 100 verified actives')).toBeInTheDocument();
    expect(screen.getByText('Date stake authorizations')).toBeInTheDocument();
    expect(screen.getByText('No-show rate')).toBeInTheDocument();
    expect(screen.getByText('Invites sent')).toBeInTheDocument();
    expect(screen.getAllByText('ops-admin').length).toBeGreaterThan(0);
    expect(screen.getByText('DFW Cohort Batch 1')).toBeInTheDocument();
    expect(screen.getAllByText('Report spike').length).toBeGreaterThan(0);
    expect(screen.getAllByText('28.57').length).toBeGreaterThan(0);
    expect(screen.getByText('Capture attestation')).toBeInTheDocument();
    expect(screen.getByText('Capture live health now')).toBeInTheDocument();
    expect(screen.getByText('Export release packet JSON')).toBeInTheDocument();
    expect(screen.getByText('Export decision summary')).toBeInTheDocument();
    expect(screen.getByText('Export blocker ledger')).toBeInTheDocument();
    expect(screen.getByText('Active stakes')).toBeInTheDocument();
    expect(screen.getByText('Past-due memberships')).toBeInTheDocument();
    expect(screen.getByText('Identity')).toBeInTheDocument();
  });

  it('renders the concierge workspace dossiers and assistive draft helper', async () => {
    renderOpsPage();

    expect(await screen.findByText('Concierge workspace')).toBeInTheDocument();
    expect(await screen.findByText('Member dossier')).toBeInTheDocument();
    expect(screen.getByText('Match dossier')).toBeInTheDocument();
    expect(screen.getByText('Active queue strategy')).toBeInTheDocument();
    expect(screen.getByText('Queue coverage')).toBeInTheDocument();
    expect(
      screen.getByText('Showing 1 prioritized match and 1 member from 24 scanned of 24 candidate matches.'),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText('Concierge queue strategy · Follow Through Priority (Follow Through)')
        .length,
    ).toBeGreaterThan(0);
    expect(screen.getByText('Active experiment context')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Experiment context is present for warm intro and proposal assist plus other journey experiments. Use it as operator-only decision context, not a member-facing score or automation trigger.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Decision-quality check')).toBeInTheDocument();
    expect(screen.getByText('Mixed Signals')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Experiment context is present, but live follow-through is the stronger signal for this next action.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Operator caution: Use the variant to understand the guidance family only;/),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Best draft posture: Clarify or hold/).length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        'Clarify or hold: ask for one current signal, soften the ask, or pause instead of treating the next step as settled.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Warm intro guidance · Avery')).toBeInTheDocument();
    expect(screen.getByText('Proposal assist · Jordan')).toBeInTheDocument();
    expect(screen.getByText('Chemistry rerank · Avery')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Avery' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Avery + Jordan' })).toBeInTheDocument();
    expect(screen.getByText('Chemistry influence')).toBeInTheDocument();
    expect(screen.getAllByText('Bounded assist applied').length).toBeGreaterThan(0);
    expect(screen.getByText('Plan readiness / proposal assist')).toBeInTheDocument();
    expect(screen.getByText('Date-day check-in / recovery loop')).toBeInTheDocument();
    expect(screen.getByText('Outcome resolution / second-date loop')).toBeInTheDocument();
    expect(screen.getByText('Mutual outcome alignment')).toBeInTheDocument();
    expect(screen.getByText('Next-step alignment / second-date or closure')).toBeInTheDocument();
    expect(
      screen.getByText('At least one member still owes a private outcome answer for this plan.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'At least one member still has not saved a private post-date outcome, so mutual next-step guidance is not settled yet.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The shared next-step loop says the match should stay lighter for now instead of forcing a more committed push.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(
        'A member explicitly asked concierge for same-day help before the current plan can settle cleanly.',
      ).length,
    ).toBeGreaterThan(0);
    expect(screen.getByText('Assistive draft helper')).toBeInTheDocument();
    expect(screen.getAllByText(/date-day help/i).length).toBeGreaterThan(0);
    const assistiveDraftCard = screen.getByText('Assistive draft helper').closest('article');
    expect(assistiveDraftCard).not.toBeNull();
    fireEvent.click(within(assistiveDraftCard!).getByRole('button', { name: 'Generate draft' }));
    expect(
      within(assistiveDraftCard!).getByDisplayValue(
        /you do not need to force today’s plan as written/i,
      ),
    ).toBeInTheDocument();
  });

  it('reloads only the concierge workspace when the operator changes selection', async () => {
    renderOpsPage();

    await screen.findByText('Member dossier');
    await screen.findByText('Dallas-Fort Worth');
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();

    fireEvent.click(screen.getByRole('button', { name: /Avery \+ Jordan/ }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const adminCalls = fetchMock.mock.calls.filter(([input]) =>
      String(input).includes('/api/admin/'),
    );
    expect(adminCalls).toHaveLength(1);
    expect(String(adminCalls[0]?.[0])).toContain(
      '/api/admin/concierge/workspace?matchId=match-1',
    );
  });

  it('reloads only the concierge workspace after a concierge mutation', async () => {
    renderOpsPage();

    await screen.findByText('Action editor');
    fireEvent.click(screen.getByRole('button', { name: 'Claim to me' }));
    fireEvent.change(screen.getByLabelText('Action summary'), {
      target: { value: 'Confirm the coffee plan before day-of reminders.' },
    });
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Create action' }));

    expect(await screen.findByText('Concierge action created.')).toBeInTheDocument();
    const adminGetCalls = fetchMock.mock.calls.filter(
      ([input, init]) =>
        String(input).includes('/api/admin/') && String(init?.method ?? 'GET') === 'GET',
    );
    expect(adminGetCalls).toHaveLength(1);
    expect(String(adminGetCalls[0]?.[0])).toContain('/api/admin/concierge/workspace');
    expect(
      fetchMock.mock.calls.some(
        ([input, init]) =>
          String(input).includes('/api/admin/concierge/actions') && init?.method === 'POST',
      ),
    ).toBe(true);
  });

  it('retains successful panels and warns when one admin source fails to refresh', async () => {
    renderOpsPage();

    await screen.findByText('stability_rcfa');
    await screen.findByText('Member dossier');
    const fetchMock = vi.mocked(fetch);
    const defaultFetch = fetchMock.getMockImplementation();
    expect(defaultFetch).toBeDefined();
    fetchMock.mockClear();
    fetchMock.mockImplementation((input, init) => {
      if (String(input).includes('/api/admin/experiments/match-ranking/rollout')) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: 'forced_test_failure' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }
      return defaultFetch!(input, init);
    });

    fireEvent.change(screen.getByLabelText('Identity filter'), {
      target: { value: 'rejected' },
    });

    expect(
      await screen.findByText(
        'Partial data: Ranking rollout could not be refreshed. Showing successful and previously loaded panels.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('stability_rcfa')).toBeInTheDocument();
    expect(screen.getByText('Dallas-Fort Worth')).toBeInTheDocument();
    expect(screen.getByText('Member dossier')).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).includes('/api/admin/concierge/workspace'),
      ),
    ).toBe(false);
  });

  it('creates and updates concierge actions with queue and timeline visibility', async () => {
    renderOpsPage();

    expect(await screen.findByText('Queue buckets')).toBeInTheDocument();
    expect(screen.getByText('Assignment and status')).toBeInTheDocument();
    expect(screen.getByText('Action editor')).toBeInTheDocument();
    expect(screen.getByText('Plan response / reschedule loop')).toBeInTheDocument();
    expect(screen.getAllByText('Needs New Time').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Claim to me' }));
    fireEvent.change(screen.getByLabelText('Action summary'), {
      target: { value: 'Confirm the coffee plan before day-of reminders.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create action' }));

    expect(await screen.findByText('Concierge action created.')).toBeInTheDocument();
    expect(screen.getAllByText('Assigned to admin-user-1').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Action status'), {
      target: { value: 'waiting_on_member' },
    });
    fireEvent.change(screen.getByLabelText('Action summary'), {
      target: { value: 'Waiting on Jordan to confirm the time window.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save action' }));

    expect(await screen.findByText('Concierge action updated.')).toBeInTheDocument();
    expect(screen.getAllByText('Waiting on member').length).toBeGreaterThan(0);
    expect(screen.getByText('Timeline and saved threads')).toBeInTheDocument();
    expect(screen.getByText('Action updated')).toBeInTheDocument();
    expect(screen.getByText('Different time requested')).toBeInTheDocument();
    expect(screen.getByText('Keep-it-light path selected')).toBeInTheDocument();
    expect(screen.getAllByText(/Interested in second date/i).length).toBeGreaterThan(0);
  }, 15000);

  it('saves warm intro packets and guided nudge workflow state inside the workspace', async () => {
    renderOpsPage();

    const introPacketCard = (
      await screen.findByRole('heading', {
        name: 'Draft member-facing intro',
      })
    ).closest('article');
    expect(introPacketCard).not.toBeNull();

    fireEvent.change(within(introPacketCard!).getByLabelText('Headline'), {
      target: { value: 'This match already has enough signal to feel easy to start.' },
    });
    fireEvent.change(within(introPacketCard!).getByLabelText(/Why this could work/i), {
      target: {
        value:
          'Both members want low-pressure first plans.\nTheir stated values overlap on consistency and kindness.',
      },
    });
    fireEvent.change(within(introPacketCard!).getByLabelText('A good first topic'), {
      target: { value: 'Ask what a simple first date looks like for them this week.' },
    });
    fireEvent.change(within(introPacketCard!).getByLabelText('What to do next'), {
      target: { value: 'Keep the first move to one easy question and one public plan idea.' },
    });
    fireEvent.click(within(introPacketCard!).getByRole('button', { name: 'Create packet' }));

    expect(await screen.findByText('Warm intro packet created.')).toBeInTheDocument();
    expect(screen.getByText('Preview meta')).toBeInTheDocument();
    expect(
      screen.getByText('This match already has enough signal to feel easy to start.'),
    ).toBeInTheDocument();

    const nudgeCard = screen
      .getByRole('heading', { name: 'Draft guided nudge' })
      .closest('article');
    expect(nudgeCard).not.toBeNull();

    expect(within(nudgeCard!).getByText('Using the recommended draft family.')).toBeInTheDocument();
    fireEvent.change(within(nudgeCard!).getByLabelText('Draft family'), {
      target: { value: 'momentum_nudge' },
    });
    fireEvent.change(within(nudgeCard!).getByLabelText('Override reason'), {
      target: { value: 'needed_softer_tone' },
    });
    fireEvent.change(within(nudgeCard!).getByLabelText('Workflow state'), {
      target: { value: 'sent_via_existing_channel' },
    });
    fireEvent.click(within(nudgeCard!).getByRole('button', { name: 'Generate draft' }));
    fireEvent.click(within(nudgeCard!).getByRole('button', { name: 'Create nudge log' }));

    expect(await screen.findByText('Guided nudge created.')).toBeInTheDocument();
    expect(screen.getAllByText('Sent via existing channel').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Concierge help requested').length).toBeGreaterThan(0);
    expect(screen.getByText('Warm intro conversion')).toBeInTheDocument();
    expect(screen.getByText('Warm intro loops')).toBeInTheDocument();
    expect(screen.getByText('Warm intro help requested')).toBeInTheDocument();
    expect(
      screen.getAllByText(
        'Draft provenance: overrode Date-day help with Momentum nudge · Needed softer tone.',
      ).length,
    ).toBeGreaterThanOrEqual(1);
  });
});
