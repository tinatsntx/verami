import type { DateDayLoopSummary } from './dateDayLoop';
import type { NextStepLoopSummary } from './nextStepAlignmentLoop';
import type { OutcomeAlignmentLoopSummary } from './outcomeAlignmentLoop';
import type { OutcomeResolutionLoopSummary } from './outcomeResolutionLoop';
import type { PlanResponseLoopSummary } from './planResponseLoop';

export type FollowThroughQueueBucket =
  | 'needs_opener_help'
  | 'conversation_stalled'
  | 'plan_assist_ready'
  | 'plan_recovery'
  | 'date_day_attention'
  | 'outcome_follow_up'
  | 'second_date_follow_up'
  | 'graceful_close_follow_up'
  | 'safety_follow_up'
  | 'resolved';

export type FollowThroughPrimaryStatus =
  | 'needs_opener_help'
  | 'conversation_stalled'
  | 'conversation_progressing'
  | 'plan_assist_ready'
  | 'plan_recovery'
  | 'date_day_attention'
  | 'outcome_follow_up'
  | 'second_date_follow_up'
  | 'graceful_close_follow_up'
  | 'safety_follow_up'
  | 'resolved';

export type FollowThroughAttentionLevel = 'light' | 'normal' | 'high';

export type FollowThroughRecommendedAction =
  | 'opening_move_assist'
  | 'conversation_reengagement'
  | 'plan_assist'
  | 'plan_recovery'
  | 'date_day_support'
  | 'outcome_follow_up'
  | 'second_date_guidance'
  | 'graceful_close_guidance'
  | 'safety_review'
  | 'monitor_only';

export type FollowThroughStalenessBucket = 'fresh' | 'aging' | 'stale' | 'inactive';

type WarmIntroLoopStatus =
  | 'intro_pending_response'
  | 'intro_waiting_on_other_member'
  | 'intro_mutual_interest'
  | 'intro_help_requested'
  | 'concierge_help_requested'
  | 'opener_ready'
  | 'opener_sent_or_chat_started'
  | 'intro_passed'
  | 'intro_closed';

export type FollowThroughWarmIntroLoop = {
  status: WarmIntroLoopStatus;
  label: string;
  summary: string;
  surfacedAt: string;
  latestResponseAt: string | null;
  conversationStartedAt: string | null;
  openerSentOrChatStarted: boolean;
};

export type FollowThroughPlan = {
  id: string;
  status: string;
  startsAt: string | null;
  updatedAt: string;
  isPast: boolean;
  feedbackCount: number;
  responseLoop: PlanResponseLoopSummary | null;
  dayOfLoop: DateDayLoopSummary | null;
  outcomeLoop: OutcomeResolutionLoopSummary | null;
  alignmentLoop: OutcomeAlignmentLoopSummary | null;
  nextStepLoop: NextStepLoopSummary | null;
};

export type MatchFollowThroughSummary = {
  primaryStatus: FollowThroughPrimaryStatus;
  queueBucket: FollowThroughQueueBucket;
  attentionLevel: FollowThroughAttentionLevel;
  recommendedAction: FollowThroughRecommendedAction;
  trajectory: string;
  currentFrictionPoint: string;
  recommendedActionText: string;
  reasonSummary: string;
  lastMeaningfulAt: string | null;
  lastMeaningfulEvent: string;
  stalenessBucket: FollowThroughStalenessBucket;
  operatorHelpAvailable: boolean;
  safetyActive: boolean;
  safetyFlags: string[];
  trustFlags: string[];
  bullets: string[];
};

export type MemberFollowThroughSummary = MatchFollowThroughSummary & {
  focusMatchId: string | null;
  focusMatchLabel: string | null;
};

export type FollowThroughMatchContext = {
  matchId: string;
  label: string;
  matchStatus: string;
  chatOpenedAt: string | null;
  introWindowClosed: boolean;
  lastActivityAt: string | null;
  messageCount: number;
  participantCount: number;
  pairReportCount: number;
  openModerationCases: number;
  warmIntroLoop: FollowThroughWarmIntroLoop | null;
  plan: FollowThroughPlan | null;
  dateStakeStatus: string | null;
};

export type FollowThroughMemberContext = {
  memberId: string;
  displayName: string;
  activeConversationCount: number;
  pendingPlanCount: number;
  pendingReflectionCount: number;
  cooledConversationCount: number;
  openModerationCases: number;
  relatedMatches: Array<{
    matchId: string;
    partnerName: string;
    lastActivityAt: string | null;
    followThrough: MatchFollowThroughSummary | null;
  }>;
};

type MeaningfulEvent = {
  at: string;
  label: string;
};

function pickLatestMeaningfulEvent(events: MeaningfulEvent[]): MeaningfulEvent | null {
  let latest: MeaningfulEvent | null = null;
  for (const event of events) {
    const parsed = new Date(event.at);
    if (Number.isNaN(parsed.getTime())) {
      continue;
    }
    if (!latest || parsed.getTime() > new Date(latest.at).getTime()) {
      latest = event;
    }
  }
  return latest;
}

function deriveStalenessBucket(lastMeaningfulAt: string | null): FollowThroughStalenessBucket {
  if (!lastMeaningfulAt) {
    return 'inactive';
  }
  const parsed = new Date(lastMeaningfulAt);
  if (Number.isNaN(parsed.getTime())) {
    return 'inactive';
  }
  const ageDays = (Date.now() - parsed.getTime()) / (1000 * 60 * 60 * 24);
  if (ageDays < 1) {
    return 'fresh';
  }
  if (ageDays < 4) {
    return 'aging';
  }
  return 'stale';
}

function buildBaseSummary(params: {
  primaryStatus: FollowThroughPrimaryStatus;
  queueBucket: FollowThroughQueueBucket;
  attentionLevel: FollowThroughAttentionLevel;
  recommendedAction: FollowThroughRecommendedAction;
  trajectory: string;
  currentFrictionPoint: string;
  recommendedActionText: string;
  reasonSummary: string;
  lastMeaningfulEvent: MeaningfulEvent | null;
  operatorHelpAvailable?: boolean;
  safetyFlags?: string[];
  trustFlags?: string[];
}): MatchFollowThroughSummary {
  const lastMeaningfulEvent = params.lastMeaningfulEvent;
  const safetyFlags = params.safetyFlags ?? [];
  const trustFlags = params.trustFlags ?? [];
  return {
    primaryStatus: params.primaryStatus,
    queueBucket: params.queueBucket,
    attentionLevel: params.attentionLevel,
    recommendedAction: params.recommendedAction,
    trajectory: params.trajectory,
    currentFrictionPoint: params.currentFrictionPoint,
    recommendedActionText: params.recommendedActionText,
    reasonSummary: params.reasonSummary,
    lastMeaningfulAt: lastMeaningfulEvent?.at ?? null,
    lastMeaningfulEvent: lastMeaningfulEvent?.label ?? 'No saved follow-through event yet.',
    stalenessBucket: deriveStalenessBucket(lastMeaningfulEvent?.at ?? null),
    operatorHelpAvailable: params.operatorHelpAvailable ?? true,
    safetyActive: safetyFlags.length > 0,
    safetyFlags,
    trustFlags,
    bullets: [
      params.trajectory,
      params.currentFrictionPoint,
      params.recommendedActionText,
      ...trustFlags,
      ...safetyFlags,
    ],
  };
}

function closedStatus(matchStatus: string): boolean {
  return ['closed', 'expired', 'archived', 'declined'].includes(matchStatus.trim().toLowerCase());
}

function buildSafetyFlags(context: FollowThroughMatchContext): string[] {
  const flags: string[] = [];
  if (context.openModerationCases > 0) {
    flags.push(`${context.openModerationCases} open moderation case(s) still need review.`);
  }
  if (context.pairReportCount > 0) {
    flags.push(`${context.pairReportCount} pair report(s) are attached to this match.`);
  }
  if (context.plan?.outcomeLoop?.needsSafetyFollowUp) {
    flags.push('A private post-plan safety concern is on file.');
  }
  if (context.plan?.alignmentLoop?.needsSafetyFollowUp) {
    flags.push('The mutual outcome loop still needs support-first handling.');
  }
  if (context.plan?.nextStepLoop?.status === 'safety_follow_up_active') {
    flags.push('The next-step loop is already in support-first mode.');
  }
  return flags;
}

function buildTrustFlags(context: FollowThroughMatchContext): string[] {
  const flags: string[] = [];
  if (context.dateStakeStatus === 'authorized') {
    flags.push('Date Stakes is already authorized for this match.');
  } else if (context.dateStakeStatus === 'pending') {
    flags.push('Date Stakes exists but still needs completion.');
  }
  if ((context.plan?.feedbackCount ?? 0) > 0) {
    flags.push(`${context.plan?.feedbackCount ?? 0} private reflection(s) are already saved.`);
  }
  if (context.warmIntroLoop?.openerSentOrChatStarted) {
    flags.push('A concierge intro already converted into a real conversation.');
  }
  return flags;
}

export function buildMatchFollowThroughSummary(
  context: FollowThroughMatchContext,
): MatchFollowThroughSummary {
  const safetyFlags = buildSafetyFlags(context);
  const trustFlags = buildTrustFlags(context);
  const lastMeaningfulEvent = pickLatestMeaningfulEvent(
    [
      context.plan?.nextStepLoop?.latestIntentAt
        ? {
            at: context.plan.nextStepLoop.latestIntentAt,
            label: 'Private next-step intent saved.',
          }
        : null,
      context.plan?.alignmentLoop?.latestAlignmentAt
        ? {
            at: context.plan.alignmentLoop.latestAlignmentAt,
            label: 'Mutual outcome alignment refreshed.',
          }
        : null,
      context.plan?.outcomeLoop?.latestOutcomeAt
        ? {
            at: context.plan.outcomeLoop.latestOutcomeAt,
            label: 'Private outcome response saved.',
          }
        : null,
      context.plan?.dayOfLoop?.latestSignalAt
        ? {
            at: context.plan.dayOfLoop.latestSignalAt,
            label: 'Date-day signal saved.',
          }
        : null,
      context.plan?.responseLoop?.latestResponseAt
        ? {
            at: context.plan.responseLoop.latestResponseAt,
            label: 'Plan response saved.',
          }
        : null,
      context.warmIntroLoop?.latestResponseAt
        ? {
            at: context.warmIntroLoop.latestResponseAt,
            label: 'Warm intro response saved.',
          }
        : null,
      context.warmIntroLoop?.conversationStartedAt
        ? {
            at: context.warmIntroLoop.conversationStartedAt,
            label: 'Warm intro converted into a chat.',
          }
        : null,
      context.warmIntroLoop?.surfacedAt
        ? {
            at: context.warmIntroLoop.surfacedAt,
            label: 'Warm intro surfaced to the member.',
          }
        : null,
      context.plan?.updatedAt
        ? {
            at: context.plan.updatedAt,
            label: 'Plan details were updated.',
          }
        : null,
      context.lastActivityAt
        ? {
            at: context.lastActivityAt,
            label: 'Conversation activity changed.',
          }
        : null,
    ].filter((value): value is MeaningfulEvent => Boolean(value)),
  );

  if (safetyFlags.length > 0) {
    return buildBaseSummary({
      primaryStatus: 'safety_follow_up',
      queueBucket: 'safety_follow_up',
      attentionLevel: 'high',
      recommendedAction: 'safety_review',
      trajectory:
        'Normal momentum handling is paused because safety or moderation context is now the main truth.',
      currentFrictionPoint:
        'Reports, moderation load, or private unsafe follow-through signals require support-first review before any new nudge goes out.',
      recommendedActionText:
        'Review the safety context first. If concierge reaches out at all, keep it private, support-led, and non-momentum-building.',
      reasonSummary:
        safetyFlags[0] ??
        'Safety or moderation context is present, so the match should stay in review.',
      lastMeaningfulEvent,
      safetyFlags,
      trustFlags,
    });
  }

  const warmIntroLoop = context.warmIntroLoop;
  if (warmIntroLoop && !warmIntroLoop.openerSentOrChatStarted && context.messageCount === 0) {
    const helpRequested =
      warmIntroLoop.status === 'intro_help_requested' ||
      warmIntroLoop.status === 'concierge_help_requested';
    const mutualReady =
      warmIntroLoop.status === 'intro_mutual_interest' || warmIntroLoop.status === 'opener_ready';
    return buildBaseSummary({
      primaryStatus: 'needs_opener_help',
      queueBucket: 'needs_opener_help',
      attentionLevel: helpRequested ? 'high' : 'normal',
      recommendedAction: 'opening_move_assist',
      trajectory: mutualReady
        ? 'The concierge intro already created mutual interest, but the first real message still has not happened.'
        : 'The concierge intro is live, but it has not converted into a real conversation yet.',
      currentFrictionPoint: helpRequested
        ? 'A member explicitly asked for help opening the match.'
        : 'The first low-pressure opener or reply still is not on file.',
      recommendedActionText:
        'Keep the next operator touch assistive: draft one easy opener or reply path instead of forcing heavier logistics.',
      reasonSummary: warmIntroLoop.summary,
      lastMeaningfulEvent,
      trustFlags,
    });
  }

  const dayOfLoop = context.plan?.dayOfLoop ?? null;
  if (
    dayOfLoop &&
    [
      'day_of_check_in_needed',
      'running_late_or_change_requested',
      'needs_day_of_help',
      'possible_no_show_help_available',
    ].includes(dayOfLoop.status)
  ) {
    return buildBaseSummary({
      primaryStatus: 'date_day_attention',
      queueBucket: 'date_day_attention',
      attentionLevel:
        dayOfLoop.status === 'possible_no_show_help_available' ||
        dayOfLoop.status === 'needs_day_of_help'
          ? 'high'
          : 'normal',
      recommendedAction: 'date_day_support',
      trajectory:
        'A live plan reached the date-day window, so same-day clarity now matters more than more momentum.',
      currentFrictionPoint:
        dayOfLoop.status === 'possible_no_show_help_available'
          ? 'A possible no-show signal is on file.'
          : dayOfLoop.status === 'needs_day_of_help'
            ? 'A member asked concierge for same-day help.'
            : dayOfLoop.status === 'running_late_or_change_requested'
              ? 'A same-day delay or change request needs a clean recovery path.'
              : 'At least one member still owes a same-day check-in.',
      recommendedActionText:
        'Offer one calm same-day support path: confirm, adjust the time, or move into factual recovery without inflating pressure.',
      reasonSummary:
        dayOfLoop.status === 'possible_no_show_help_available'
          ? 'A member reported a possible no-show and needs support-first follow-through.'
          : dayOfLoop.status === 'needs_day_of_help'
            ? 'A member explicitly asked concierge for same-day help before the plan can settle cleanly.'
            : dayOfLoop.status === 'running_late_or_change_requested'
              ? 'A same-day delay or timing change is now the main blocker.'
              : 'At least one member still owes a same-day check-in on the live plan.',
      lastMeaningfulEvent,
      trustFlags,
    });
  }

  const responseLoop = context.plan?.responseLoop ?? null;
  if (
    responseLoop &&
    ['needs_new_time', 'not_ready_to_confirm', 'reconfirming_plan'].includes(responseLoop.status)
  ) {
    return buildBaseSummary({
      primaryStatus: 'plan_recovery',
      queueBucket: 'plan_recovery',
      attentionLevel:
        responseLoop.status === 'needs_new_time' || responseLoop.helpRequestedMemberIds.length > 0
          ? 'high'
          : 'normal',
      recommendedAction: 'plan_recovery',
      trajectory:
        'The match reached a live plan, but the logistics now need recovery before it can hold.',
      currentFrictionPoint:
        responseLoop.status === 'needs_new_time'
          ? 'A member said the current time does not work.'
          : responseLoop.status === 'not_ready_to_confirm'
            ? 'A member wants more conversation before confirming the plan.'
            : 'The plan changed after earlier replies, so at least one member needs to reconfirm.',
      recommendedActionText:
        'Use one grounded recovery move: reconfirm the current plan, offer one easier time, or slow the thread down for one more real exchange.',
      reasonSummary:
        responseLoop.status === 'needs_new_time'
          ? 'A member asked for a different time before this plan can settle.'
          : responseLoop.status === 'not_ready_to_confirm'
            ? 'A member wants more chat or is not ready to confirm this plan yet.'
            : 'The plan changed after earlier replies, so at least one member still needs to reconfirm.',
      lastMeaningfulEvent,
      trustFlags,
    });
  }

  if (
    responseLoop &&
    ['awaiting_my_plan_response', 'plan_response_ready'].includes(responseLoop.status)
  ) {
    return buildBaseSummary({
      primaryStatus: 'plan_assist_ready',
      queueBucket: 'plan_assist_ready',
      attentionLevel: 'normal',
      recommendedAction: 'plan_assist',
      trajectory:
        'A live plan exists, and the main remaining job is getting a clean, truthful response on file.',
      currentFrictionPoint:
        responseLoop.status === 'awaiting_my_plan_response'
          ? 'A member still has not reviewed the current plan details.'
          : 'A member viewed the plan but still owes a direct response.',
      recommendedActionText:
        'Keep the next operator step light and specific: restate the current plan, make the answer path easy, and avoid rebuilding logistics from scratch.',
      reasonSummary:
        responseLoop.status === 'awaiting_my_plan_response'
          ? 'A member still has not viewed the current plan details.'
          : 'A member has viewed the current plan and still owes a direct response.',
      lastMeaningfulEvent,
      trustFlags,
    });
  }

  const nextStepLoop = context.plan?.nextStepLoop ?? null;
  const alignmentLoop = context.plan?.alignmentLoop ?? null;
  const outcomeLoop = context.plan?.outcomeLoop ?? null;

  if (
    nextStepLoop?.status === 'graceful_close_recommended' ||
    alignmentLoop?.status === 'graceful_close_ready' ||
    outcomeLoop?.status === 'graceful_close'
  ) {
    return buildBaseSummary({
      primaryStatus: 'graceful_close_follow_up',
      queueBucket: 'graceful_close_follow_up',
      attentionLevel: 'normal',
      recommendedAction: 'graceful_close_guidance',
      trajectory:
        'The post-date loop has settled toward a respectful close rather than more momentum.',
      currentFrictionPoint:
        'The useful next move is clarity and closure, not another attempt to revive the connection.',
      recommendedActionText:
        'Help the member close it cleanly with one short, kind note that reduces ambiguity without over-explaining.',
      reasonSummary:
        'The private post-date loop points toward a calm close rather than another date.',
      lastMeaningfulEvent,
      trustFlags,
    });
  }

  if (
    nextStepLoop?.status === 'ready_for_second_date_proposal' ||
    nextStepLoop?.status === 'second_date_possible' ||
    alignmentLoop?.status === 'mutual_second_date_ready' ||
    outcomeLoop?.status === 'interested_in_second_date'
  ) {
    return buildBaseSummary({
      primaryStatus: 'second_date_follow_up',
      queueBucket: 'second_date_follow_up',
      attentionLevel: nextStepLoop?.status === 'ready_for_second_date_proposal' ? 'high' : 'normal',
      recommendedAction: 'second_date_guidance',
      trajectory:
        'The post-date loop carries enough positive signal to support a careful second-date follow-through.',
      currentFrictionPoint:
        nextStepLoop?.status === 'ready_for_second_date_proposal'
          ? 'At least one member explicitly wants help shaping a second-date proposal.'
          : 'The mutual interest is there, but the next ask still needs a low-pressure shape.',
      recommendedActionText:
        'Guide one low-pressure second-date bridge or proposal that stays specific, public, and easy to answer.',
      reasonSummary:
        nextStepLoop?.status === 'ready_for_second_date_proposal'
          ? 'A member already asked for help shaping a low-pressure second-date proposal.'
          : 'The post-date loop supports another date, but it still needs a careful, non-assumptive ask.',
      lastMeaningfulEvent,
      trustFlags,
    });
  }

  if (
    outcomeLoop &&
    [
      'awaiting_my_outcome_resolution',
      'outcome_resolution_ready',
      'needs_recovery',
      'plan_happened',
      'plan_did_not_happen',
      'not_sure_yet',
    ].includes(outcomeLoop.status)
  ) {
    return buildBaseSummary({
      primaryStatus: 'outcome_follow_up',
      queueBucket: 'outcome_follow_up',
      attentionLevel:
        outcomeLoop.status === 'needs_recovery' || outcomeLoop.status === 'plan_did_not_happen'
          ? 'high'
          : 'normal',
      recommendedAction: 'outcome_follow_up',
      trajectory:
        'The first-date window is behind them, but the shared next step is still not fully resolved.',
      currentFrictionPoint:
        outcomeLoop.status === 'awaiting_my_outcome_resolution'
          ? 'A member still has not reviewed the private post-plan check-in.'
          : outcomeLoop.status === 'outcome_resolution_ready'
            ? 'A member viewed the private post-plan check-in and still owes an answer.'
            : outcomeLoop.status === 'needs_recovery'
              ? 'The plan did not land cleanly and needs recovery or support.'
              : outcomeLoop.status === 'plan_did_not_happen'
                ? 'At least one member said the plan did not happen.'
                : outcomeLoop.status === 'not_sure_yet'
                  ? 'The post-date answer is still soft and undecided.'
                  : 'The plan happened, but the next step is not yet aligned.',
      recommendedActionText:
        'Capture the private outcome honestly first, then help with recovery, a softer hold, or a clean next step only if the saved signals support it.',
      reasonSummary:
        outcomeLoop.status === 'awaiting_my_outcome_resolution'
          ? 'A member still has not reviewed the private outcome check-in for the past plan.'
          : outcomeLoop.status === 'outcome_resolution_ready'
            ? 'A member reviewed the private outcome check-in and still owes a saved answer.'
            : outcomeLoop.status === 'needs_recovery'
              ? 'The plan did not land cleanly and at least one member needs recovery follow-up.'
              : outcomeLoop.status === 'plan_did_not_happen'
                ? 'At least one member said the plan did not happen, so recovery or closure guidance now matters more than momentum.'
                : outcomeLoop.status === 'not_sure_yet'
                  ? 'The saved post-date picture is still soft enough that concierge should lower pressure, not harden the next step.'
                  : 'At least one member said the plan happened, but the next-step outcome is not aligned yet.',
      lastMeaningfulEvent,
      trustFlags,
    });
  }

  const conversationStaleness = deriveStalenessBucket(
    lastMeaningfulEvent?.at ?? context.lastActivityAt,
  );
  if (context.messageCount > 0 && conversationStaleness === 'stale') {
    return buildBaseSummary({
      primaryStatus: 'conversation_stalled',
      queueBucket: 'conversation_stalled',
      attentionLevel: 'normal',
      recommendedAction: 'conversation_reengagement',
      trajectory: 'A real conversation started, then cooled before the next step became concrete.',
      currentFrictionPoint:
        'The most recent meaningful thread activity is old enough that a normal plan push would feel forced.',
      recommendedActionText:
        'Use one light re-engagement nudge or reply assist that is easy to answer and easy to ignore.',
      reasonSummary:
        'The conversation cooled before the next step became concrete, so a recovery nudge is more truthful than a plan push.',
      lastMeaningfulEvent,
      trustFlags,
    });
  }

  if (context.messageCount > 0) {
    return buildBaseSummary({
      primaryStatus: 'plan_assist_ready',
      queueBucket: 'plan_assist_ready',
      attentionLevel: 'normal',
      recommendedAction: 'plan_assist',
      trajectory:
        'There is enough live conversation on file to support a grounded, low-pressure planning assist.',
      currentFrictionPoint:
        'The match has reciprocal momentum, but the thread still needs help turning that into a simple next step.',
      recommendedActionText:
        'Bridge from live conversation into one easy plan suggestion or one light planning question.',
      reasonSummary: 'The conversation has enough signal for concierge planning support.',
      lastMeaningfulEvent,
      trustFlags,
    });
  }

  if (closedStatus(context.matchStatus) || context.introWindowClosed) {
    return buildBaseSummary({
      primaryStatus: 'resolved',
      queueBucket: 'resolved',
      attentionLevel: 'light',
      recommendedAction: 'monitor_only',
      trajectory: 'This thread is no longer a live momentum problem for concierge to solve.',
      currentFrictionPoint:
        'No active follow-through loop is open because the match is already closed or the intro window expired cleanly.',
      recommendedActionText:
        'Leave the record descriptive, and keep operator time on active live threads instead.',
      reasonSummary: 'No active concierge issue is open for this match.',
      lastMeaningfulEvent,
      trustFlags,
      operatorHelpAvailable: false,
    });
  }

  if (context.chatOpenedAt || context.messageCount === 0) {
    return buildBaseSummary({
      primaryStatus: 'needs_opener_help',
      queueBucket: 'needs_opener_help',
      attentionLevel: 'normal',
      recommendedAction: 'opening_move_assist',
      trajectory: 'The match is live, but it still needs the first real exchange to become useful.',
      currentFrictionPoint:
        'No opener or reply is on file yet, so the thread still needs an easy first move.',
      recommendedActionText:
        'Help the quieter side with one grounded opener or reply that lowers the cost of getting started.',
      reasonSummary: 'The match is live, but no real opener or reply is on file yet.',
      lastMeaningfulEvent,
      trustFlags,
    });
  }

  return buildBaseSummary({
    primaryStatus: 'resolved',
    queueBucket: 'resolved',
    attentionLevel: 'light',
    recommendedAction: 'monitor_only',
    trajectory: 'No active concierge follow-through loop is currently open.',
    currentFrictionPoint: 'The match does not currently show a live operator-owned blocker.',
    recommendedActionText: 'Keep the record visible, but prioritize more active threads first.',
    reasonSummary: 'No active concierge issue is open for this match.',
    lastMeaningfulEvent,
    trustFlags,
    operatorHelpAvailable: false,
  });
}

function attentionWeight(level: FollowThroughAttentionLevel): number {
  if (level === 'high') {
    return 3;
  }
  if (level === 'normal') {
    return 2;
  }
  return 1;
}

export function buildMemberFollowThroughSummary(
  context: FollowThroughMemberContext,
): MemberFollowThroughSummary {
  const focusMatch = [...context.relatedMatches].sort((left, right) => {
    const leftWeight = attentionWeight(left.followThrough?.attentionLevel ?? 'light');
    const rightWeight = attentionWeight(right.followThrough?.attentionLevel ?? 'light');
    if (rightWeight !== leftWeight) {
      return rightWeight - leftWeight;
    }
    const leftTime = left.followThrough?.lastMeaningfulAt
      ? new Date(left.followThrough.lastMeaningfulAt).getTime()
      : 0;
    const rightTime = right.followThrough?.lastMeaningfulAt
      ? new Date(right.followThrough.lastMeaningfulAt).getTime()
      : 0;
    return rightTime - leftTime;
  })[0];

  const focusSummary = focusMatch?.followThrough ?? null;
  if (focusSummary) {
    return {
      ...focusSummary,
      trajectory: `${context.displayName}'s clearest live follow-through sits with ${focusMatch.partnerName}. ${focusSummary.trajectory}`,
      bullets: [
        `${focusMatch.partnerName} is the highest-attention live thread right now.`,
        ...focusSummary.bullets,
      ],
      focusMatchId: focusMatch.matchId,
      focusMatchLabel: focusMatch.partnerName,
      safetyActive: focusSummary.safetyActive || context.openModerationCases > 0,
      safetyFlags:
        context.openModerationCases > 0
          ? [
              `${context.openModerationCases} open moderation case(s) still touch this member.`,
              ...focusSummary.safetyFlags,
            ]
          : focusSummary.safetyFlags,
    };
  }

  const fallback = buildBaseSummary({
    primaryStatus:
      context.openModerationCases > 0
        ? 'safety_follow_up'
        : context.pendingReflectionCount > 0
          ? 'outcome_follow_up'
          : context.pendingPlanCount > 0 || context.activeConversationCount > 0
            ? 'plan_assist_ready'
            : context.cooledConversationCount > 0
              ? 'conversation_stalled'
              : 'resolved',
    queueBucket:
      context.openModerationCases > 0
        ? 'safety_follow_up'
        : context.pendingReflectionCount > 0
          ? 'outcome_follow_up'
          : context.pendingPlanCount > 0 || context.activeConversationCount > 0
            ? 'plan_assist_ready'
            : context.cooledConversationCount > 0
              ? 'conversation_stalled'
              : 'resolved',
    attentionLevel: context.openModerationCases > 0 ? 'high' : 'normal',
    recommendedAction:
      context.openModerationCases > 0
        ? 'safety_review'
        : context.pendingReflectionCount > 0
          ? 'outcome_follow_up'
          : context.pendingPlanCount > 0 || context.activeConversationCount > 0
            ? 'plan_assist'
            : context.cooledConversationCount > 0
              ? 'conversation_reengagement'
              : 'monitor_only',
    trajectory:
      context.pendingReflectionCount > 0
        ? `${context.displayName} still has private post-plan follow-through open.`
        : context.pendingPlanCount > 0
          ? `${context.displayName} still has live plan or planning work open.`
          : context.activeConversationCount > 0
            ? `${context.displayName} still has active conversations that may need concierge help.`
            : context.cooledConversationCount > 0
              ? `${context.displayName} has cooled conversations that may need recovery help.`
              : `${context.displayName} does not currently show a live concierge-owned blocker.`,
    currentFrictionPoint:
      context.openModerationCases > 0
        ? 'Open moderation work takes priority over normal momentum handling.'
        : context.pendingReflectionCount > 0
          ? 'Past plans are still missing clean private follow-through.'
          : context.pendingPlanCount > 0
            ? 'Active planning threads still need a grounded next step.'
            : context.activeConversationCount > 0
              ? 'Some live conversations still may need help getting to a clear next step.'
              : context.cooledConversationCount > 0
                ? 'Momentum cooled before the next step fully landed.'
                : 'No urgent follow-through issue is active right now.',
    recommendedActionText:
      context.openModerationCases > 0
        ? 'Pause momentum nudges and review the safety context first.'
        : context.pendingReflectionCount > 0
          ? 'Capture or review private post-plan follow-through before pushing any stronger next move.'
          : context.pendingPlanCount > 0 || context.activeConversationCount > 0
            ? 'Prioritize the clearest live planning assist first.'
            : context.cooledConversationCount > 0
              ? 'Keep any re-engagement light and optional.'
              : 'Monitor only; operator time is better spent on more active threads.',
    reasonSummary:
      context.openModerationCases > 0
        ? `${context.openModerationCases} open moderation case(s) still touch this member.`
        : context.pendingReflectionCount > 0
          ? `${context.pendingReflectionCount} past plan(s) still need private follow-through.`
          : context.pendingPlanCount > 0
            ? `${context.pendingPlanCount} plan thread(s) still need operator follow-through.`
            : context.activeConversationCount > 0
              ? `${context.activeConversationCount} active conversation(s) still need a grounded next step.`
              : context.cooledConversationCount > 0
                ? `${context.cooledConversationCount} cooled conversation(s) could use recovery help.`
                : 'No active concierge issue is open for this member.',
    lastMeaningfulEvent: pickLatestMeaningfulEvent(
      context.relatedMatches
        .map((match) =>
          match.followThrough?.lastMeaningfulAt
            ? {
                at: match.followThrough.lastMeaningfulAt,
                label: `${match.partnerName}: ${match.followThrough.lastMeaningfulEvent}`,
              }
            : null,
        )
        .filter((value): value is MeaningfulEvent => Boolean(value)),
    ),
    operatorHelpAvailable: context.openModerationCases > 0 || context.activeConversationCount > 0,
    safetyFlags:
      context.openModerationCases > 0
        ? [`${context.openModerationCases} open moderation case(s) still touch this member.`]
        : [],
  });

  return {
    ...fallback,
    focusMatchId: null,
    focusMatchLabel: null,
  };
}
