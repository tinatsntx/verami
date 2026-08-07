import { buildPlanReadinessModel, type PlanReadinessModel } from './planReadiness';
import { buildWhyThisMatchBullets } from './suggestions';

export type ConciergeQueueBucket =
  | 'needs_action'
  | 'waiting_on_member'
  | 'needs_opener_help'
  | 'conversation_stalled'
  | 'plan_assist_ready'
  | 'plan_recovery'
  | 'date_day_attention'
  | 'outcome_follow_up'
  | 'second_date_follow_up'
  | 'graceful_close_follow_up'
  | 'safety_follow_up'
  | 'resolved'
  | 'closed'
  | 'safety_review';
export type ConciergeQueuePriority = 'light' | 'normal' | 'high';
export type ConciergeActionTargetType = 'member' | 'match';
export type ConciergeActionStatus =
  | 'needs_action'
  | 'waiting_on_member'
  | 'resolved'
  | 'closed'
  | 'safety_review';
export type ConciergeActionType =
  | 'member_follow_up'
  | 'match_plan_support'
  | 'post_date_follow_up'
  | 'stake_support'
  | 'safety_review'
  | 'internal_note'
  | 'warm_intro_packet'
  | 'guided_nudge';

export type WarmIntroWorkflowStatus = 'draft' | 'ready' | 'superseded' | 'archived';
export type GuidedNudgeWorkflowStatus =
  | 'drafted'
  | 'copied'
  | 'sent_via_existing_channel'
  | 'dismissed';
export type OperatorDraftOverrideReason =
  | 'member_signal_changed'
  | 'safety_context'
  | 'too_early'
  | 'too_pushy'
  | 'needed_softer_tone'
  | 'needed_more_direct_tone'
  | 'other';
export type WarmIntroAudience = 'member_a' | 'member_b' | 'both';
export type WarmIntroMemberLifecycleStatus =
  | 'intro_pending_view'
  | 'intro_response_needed'
  | 'intro_interested'
  | 'intro_need_help'
  | 'intro_not_now'
  | 'intro_pass'
  | 'intro_archived';
export type WarmIntroResponseIntent = 'interested' | 'need_help' | 'not_now' | 'pass';
export type WarmIntroMemberSide = 'member_a' | 'member_b';
export type WarmIntroLoopStatus =
  | 'intro_pending_response'
  | 'intro_waiting_on_other_member'
  | 'intro_mutual_interest'
  | 'intro_help_requested'
  | 'concierge_help_requested'
  | 'opener_ready'
  | 'opener_sent_or_chat_started'
  | 'intro_passed'
  | 'intro_closed';

function isWarmIntroHelpRequestedStatus(status: WarmIntroLoopStatus | null | undefined): boolean {
  return status === 'intro_help_requested' || status === 'concierge_help_requested';
}

export type OperatorDraftProvenanceRecord = {
  suggestedPromptFamily: ConciergePromptFamily | null;
  suggestedDraftPosture: ConciergeOperatorDraftPosture | null;
  chosenPromptFamily: ConciergePromptFamily | null;
  followedSuggestedFamily: boolean | null;
  overrideReason: OperatorDraftOverrideReason | null;
};

export type WarmIntroMemberContent = {
  headline: string;
  whyThisCouldWork: string[];
  conversationStarter: string;
  goodNextStep: string;
  safetyNote: string | null;
};

export type WarmIntroPacketRecord = {
  id: string;
  matchId: string;
  status: WarmIntroWorkflowStatus;
  audience: WarmIntroAudience;
  headline: string;
  whyThisCouldWork: string[];
  conversationStarter: string;
  goodNextStep: string;
  safetyNote: string | null;
  internalNote: string | null;
  createdBy: string;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  memberStates: WarmIntroLoopMemberState[];
};

export type WarmIntroLoopMemberState = {
  memberId: string;
  memberName: string;
  memberSide: WarmIntroMemberSide;
  lifecycleStatus: WarmIntroMemberLifecycleStatus;
  responseIntent: WarmIntroResponseIntent | null;
  viewedAt: string | null;
  respondedAt: string | null;
};

export type WarmIntroLoopSummary = {
  packetId: string;
  status: WarmIntroLoopStatus;
  label: string;
  summary: string;
  createdAt: string;
  surfacedAt: string;
  latestResponseAt: string | null;
  memberStates: WarmIntroLoopMemberState[];
  conversionSignals: string[];
  waitingOnMemberIds: string[];
  mutualInterest: boolean;
  openerReady: boolean;
  openerSentOrChatStarted: boolean;
  conversationStartedAt: string | null;
};

export type GuidedNudgeRecord = {
  matchId: string;
  status: GuidedNudgeWorkflowStatus;
  summary: string;
  draftText: string | null;
  internalNote: string | null;
  createdBy: string;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ConciergeActionSummary = {
  id: string;
  targetType: ConciergeActionTargetType;
  targetId: string;
  actionType: string;
  status: ConciergeActionStatus;
  workflowStatus: string | null;
  summary: string;
  reasonTags: string[];
  assignedTo: string | null;
  updatedAt: string;
};

export type ConciergeActionRecord = {
  id: string;
  targetType: ConciergeActionTargetType;
  targetId: string;
  actionType: string;
  status: ConciergeActionStatus;
  workflowStatus: string | null;
  audience: WarmIntroAudience | null;
  summary: string;
  body: string | null;
  reasonTags: string[];
  draftProvenance: OperatorDraftProvenanceRecord | null;
  memberContent: WarmIntroMemberContent | null;
  memberStates: WarmIntroLoopMemberState[];
  draftText: string | null;
  createdBy: string;
  updatedBy: string | null;
  assignedTo: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  closedAt: string | null;
  warmIntro: WarmIntroPacketRecord | null;
  guidedNudge: GuidedNudgeRecord | null;
};

export type ConciergeActionTimelineEvent = {
  id: string;
  actionId: string;
  actor: string;
  eventType: string;
  targetType: ConciergeActionTargetType | null;
  targetId: string | null;
  status: ConciergeActionStatus | null;
  workflowStatus: string | null;
  summary: string | null;
  draftProvenance: OperatorDraftProvenanceRecord | null;
  notes: string | null;
  createdAt: string;
};

export type AdminJourneyExperimentKey =
  | 'warm_intro_guidance_v1'
  | 'conversation_reengagement_v1'
  | 'proposal_assist_v1'
  | 'chemistry_rerank_v1'
  | 'concierge_queue_strategy_v1';

export type AdminJourneyExperimentSummary = {
  userId: string;
  userLabel: string;
  key: AdminJourneyExperimentKey;
  variant: string;
  memberVisible: boolean;
  copyFamily: string | null;
  latestExposureSurface: string | null;
  latestExposureAt: string | null;
  latestOutcomeType: string | null;
  latestOutcomeAt: string | null;
};

export type ConciergeQueueState = {
  bucket: ConciergeQueueBucket;
  priority: ConciergeQueuePriority;
  reasonSummary: string;
  lastTouchedAt: string | null;
  latestAction: ConciergeActionSummary | null;
  actionCount: number;
};

export type QueueMember = {
  id: string;
  displayName: string;
  email: string | null;
  city: string | null;
  state: string | null;
  membershipTier: 'FREE_CORE' | 'FOUNDING' | 'MEMBER';
  verificationLabel: string;
  activeConversationCount: number;
  pendingPlanCount: number;
  cooledConversationCount: number;
  relatedMatchId: string | null;
  queueState: ConciergeQueueState;
  warmIntroLoop: WarmIntroLoopSummary | null;
  followThrough: MemberFollowThroughSummary | null;
};

export type QueueMatch = {
  matchId: string;
  label: string;
  status: string;
  lastActivityAt: string | null;
  messageCount: number;
  planStatus: string | null;
  stakeStatus: string | null;
  queueState: ConciergeQueueState;
  warmIntroLoop: WarmIntroLoopSummary | null;
  followThrough: MatchFollowThroughSummary | null;
};

export type ConciergeSnapshotSummary = {
  relationshipIntent: string | null;
  ageRange: { min: number | null; max: number | null } | null;
  distanceKm: number | null;
  values: string[];
  interests: string[];
  dealbreakers: string[];
  politicsConsent: boolean;
  politics: {
    leaning: string;
    importance: string;
    openness: string;
  } | null;
};

export type MatchFeedbackSummary = {
  memberId: string | null;
  memberName: string;
  submittedAt: string;
  followUpInterest: 'yes' | 'maybe' | 'no' | null;
  connection: number | null;
  logistics: number | null;
  feltSafe: number | null;
  notes: string | null;
};

export type PlanResponseIntent =
  | 'confirm_interest'
  | 'need_different_time'
  | 'need_more_chat_first'
  | 'not_interested_in_this_plan'
  | 'ask_concierge_for_help';

export type PlanResponseState =
  | 'no_plan_response_needed'
  | 'awaiting_my_plan_response'
  | 'plan_response_ready'
  | 'needs_new_time'
  | 'not_ready_to_confirm'
  | 'reconfirming_plan'
  | 'plan_confirmed'
  | 'follow_up_after_plan'
  | 'conversation_closed';

export type PlanResponseLoopMemberState = {
  memberId: string;
  memberName: string;
  status: PlanResponseState;
  viewedAt: string | null;
  intent: PlanResponseIntent | null;
  respondedAt: string | null;
  needsResponse: boolean;
  needsRecovery: boolean;
};

export type PlanResponseLoopSummary = {
  status: PlanResponseState;
  memberStates: PlanResponseLoopMemberState[];
  waitingOnMemberIds: string[];
  pendingViewMemberIds: string[];
  readyToRespondMemberIds: string[];
  needsNewTimeMemberIds: string[];
  notReadyMemberIds: string[];
  helpRequestedMemberIds: string[];
  confirmedMemberIds: string[];
  latestResponseAt: string | null;
  allConfirmed: boolean;
  needsRecovery: boolean;
};

export type DateDaySignalKind =
  | 'still_on'
  | 'running_late'
  | 'need_new_time'
  | 'help_me'
  | 'report_no_show';

export type DateDayState =
  | 'plan_upcoming'
  | 'day_of_check_in_needed'
  | 'all_set_for_plan'
  | 'running_late_or_change_requested'
  | 'needs_day_of_help'
  | 'possible_no_show_help_available'
  | 'post_plan_reflection_ready'
  | 'conversation_closed';

export type DateDayLoopMemberState = {
  memberId: string;
  memberName: string;
  status: DateDayState;
  viewedAt: string | null;
  kind: DateDaySignalKind | null;
  signaledAt: string | null;
  feedbackSubmitted: boolean;
};

export type DateDayLoopSummary = {
  status: DateDayState;
  memberStates: DateDayLoopMemberState[];
  waitingOnMemberIds: string[];
  viewedMemberIds: string[];
  pendingSignalMemberIds: string[];
  stillOnMemberIds: string[];
  runningLateMemberIds: string[];
  needsNewTimeMemberIds: string[];
  helpRequestedMemberIds: string[];
  noShowReportedMemberIds: string[];
  latestSignalAt: string | null;
  allSet: boolean;
  needsRecovery: boolean;
};

export type OutcomeResolutionIntent =
  | 'happened_and_interested'
  | 'happened_not_sure'
  | 'happened_not_continuing'
  | 'did_not_happen_need_recovery'
  | 'did_not_happen_not_continuing'
  | 'need_concierge_help'
  | 'felt_unsafe';

export type OutcomeResolutionState =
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

export type OutcomeResolutionLoopMemberState = {
  memberId: string;
  memberName: string;
  status: OutcomeResolutionState;
  viewedAt: string | null;
  intent: OutcomeResolutionIntent | null;
  respondedAt: string | null;
  needsResponse: boolean;
  needsRecovery: boolean;
  needsSafetyFollowUp: boolean;
};

export type OutcomeResolutionLoopSummary = {
  status: OutcomeResolutionState;
  memberStates: OutcomeResolutionLoopMemberState[];
  waitingOnMemberIds: string[];
  pendingViewMemberIds: string[];
  readyToRespondMemberIds: string[];
  happenedMemberIds: string[];
  didNotHappenMemberIds: string[];
  interestedMemberIds: string[];
  notSureMemberIds: string[];
  gracefulCloseMemberIds: string[];
  helpRequestedMemberIds: string[];
  unsafeMemberIds: string[];
  latestOutcomeAt: string | null;
  allResponded: boolean;
  needsRecovery: boolean;
  needsSafetyFollowUp: boolean;
};

export type OutcomeAlignmentState =
  | 'no_alignment_needed'
  | 'awaiting_other_outcome'
  | 'mutual_second_date_ready'
  | 'mutual_not_sure'
  | 'one_sided_interest'
  | 'needs_concierge_follow_up'
  | 'graceful_close_ready'
  | 'safety_follow_up'
  | 'conversation_closed';

export type OutcomeAlignmentLoopMemberState = {
  memberId: string;
  memberName: string;
  status: OutcomeResolutionState;
  viewedAt: string | null;
  intent: OutcomeResolutionIntent | null;
  respondedAt: string | null;
  needsResponse: boolean;
  needsRecovery: boolean;
  needsSafetyFollowUp: boolean;
};

export type OutcomeAlignmentLoopSummary = {
  status: OutcomeAlignmentState;
  memberStates: OutcomeAlignmentLoopMemberState[];
  waitingOnMemberIds: string[];
  interestedMemberIds: string[];
  notSureMemberIds: string[];
  gracefulCloseMemberIds: string[];
  helpRequestedMemberIds: string[];
  unsafeMemberIds: string[];
  latestAlignmentAt: string | null;
  mutualSecondDateReady: boolean;
  oneSidedInterest: boolean;
  needsConciergeFollowUp: boolean;
  needsSafetyFollowUp: boolean;
};

export type NextStepIntent =
  | 'help_me_plan_second_date'
  | 'i_want_more_chat_first'
  | 'not_ready_yet'
  | 'help_me_close_kindly'
  | 'i_need_concierge_help';

export type NextStepAlignmentState =
  | 'no_next_step_needed'
  | 'second_date_possible'
  | 'ready_for_second_date_proposal'
  | 'keep_it_light_for_now'
  | 'waiting_on_more_time'
  | 'graceful_close_recommended'
  | 'concierge_follow_up_available'
  | 'safety_follow_up_active'
  | 'conversation_closed';

export type NextStepLoopMemberState = {
  memberId: string;
  memberName: string;
  viewedAt: string | null;
  intent: NextStepIntent | null;
  respondedAt: string | null;
  needsReview: boolean;
  canRespond: boolean;
  wantsSecondDateHelp: boolean;
  wantsMoreChatFirst: boolean;
  wantsToPause: boolean;
  wantsClosureHelp: boolean;
  wantsConciergeHelp: boolean;
};

export type NextStepLoopSummary = {
  status: NextStepAlignmentState;
  alignmentStatus: OutcomeAlignmentState;
  memberStates: NextStepLoopMemberState[];
  viewedMemberIds: string[];
  waitingOnReviewMemberIds: string[];
  secondDateHelpMemberIds: string[];
  keepLightMemberIds: string[];
  notReadyMemberIds: string[];
  closureHelpMemberIds: string[];
  conciergeHelpMemberIds: string[];
  latestIntentAt: string | null;
  recommendsSecondDateAssist: boolean;
  recommendsClosureAssist: boolean;
  recommendsConciergeIntervention: boolean;
  recommendsPause: boolean;
};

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

export type MatchFollowThroughSummary = {
  primaryStatus: FollowThroughPrimaryStatus;
  queueBucket: ConciergeQueueBucket;
  attentionLevel: ConciergeQueuePriority;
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

export type MatchPlanSummary = {
  id: string;
  status: string;
  activity: string | null;
  venue: string | null;
  startsAt: string | null;
  updatedAt: string;
  isPast: boolean;
  feedbacks: MatchFeedbackSummary[];
  responseLoop: PlanResponseLoopSummary | null;
  dayOfLoop: DateDayLoopSummary | null;
  outcomeLoop: OutcomeResolutionLoopSummary | null;
  alignmentLoop?: OutcomeAlignmentLoopSummary | null;
  nextStepLoop?: NextStepLoopSummary | null;
};

export type MatchStakeSummary = {
  id: string;
  status: string;
  amountCents: number;
  currency: string;
  graceWindowHours: number;
  ruleOutcome: string | null;
  authorizedAt: string | null;
  releasedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type MemberOutcomeHighlight = {
  matchId: string;
  partnerName: string;
  planStartsAt: string | null;
  submittedAt: string;
  followUpInterest: 'yes' | 'maybe' | 'no' | null;
  connection: number | null;
  logistics: number | null;
  feltSafe: number | null;
  notes: string | null;
};

export type MemberRelatedMatch = {
  matchId: string;
  partnerId: string | null;
  partnerName: string;
  status: string;
  lastActivityAt: string | null;
  introWindowClosed: boolean;
  unread: boolean;
  messageCount: number;
  plan: MatchPlanSummary | null;
  dateStake: MatchStakeSummary | null;
  warmIntroLoop: WarmIntroLoopSummary | null;
  followThrough: MatchFollowThroughSummary | null;
};

export type MemberDossier = {
  member: {
    id: string;
    displayName: string;
    email: string | null;
    city: string | null;
    state: string | null;
    bio: string | null;
    launchMode: string | null;
    intakeStatus: 'not_started' | 'in_progress' | 'submitted';
    membershipTier: 'FREE_CORE' | 'FOUNDING' | 'MEMBER';
    planStatus: string;
    membershipActiveUntil: string | null;
    membershipSource: string | null;
    verificationLabel: string;
    phoneVerified: boolean;
    selfieStatus: string;
    faceCheckStatus: string;
    moderationState: string | null;
    profileReadinessPercent: number;
  };
  snapshotSummary: ConciergeSnapshotSummary;
  relationshipProfile: {
    band: 'FOUNDATION' | 'GROWING' | 'HIGH_SIGNAL';
    overallScore: number;
    trustScore: number;
    outcomeScore: number;
    summaryBullets: string[];
    behavior: {
      activeDays30: number;
      chatsOpened30: number;
      messagesSent30: number;
      successfulDates90: number;
      noShowOrFailedDates90: number;
      reportsAgainst90: number;
      outcomeScore: number;
    };
  };
  counts: {
    totalMatches: number;
    activeConversationCount: number;
    cooledConversationCount: number;
    pendingPlanCount: number;
    pendingReflectionCount: number;
    unreadMatches: number;
    reportsAgainst90: number;
    openModerationCases: number;
  };
  flags: string[];
  nextBestActions: Array<{
    key: string;
    title: string;
    detail: string;
    conciergeMode: string;
    ctaPath: string;
  }>;
  recentOutcomeHighlights: MemberOutcomeHighlight[];
  relatedMatches: MemberRelatedMatch[];
  warmIntroLoops: Array<{
    matchId: string;
    partnerName: string;
    label: string;
    summary: string;
  }>;
  queueState: ConciergeQueueState;
  followThrough: MemberFollowThroughSummary | null;
};

export type MatchParticipant = {
  id: string;
  displayName: string;
  email: string | null;
  age: number | null;
  city: string | null;
  state: string | null;
  membershipTier: 'FREE_CORE' | 'FOUNDING' | 'MEMBER';
  verificationLabel: string;
  phoneVerified: boolean;
  selfieStatus: string;
  moderationState: string | null;
  snapshotSummary: ConciergeSnapshotSummary;
};

export type MatchDossier = {
  match: {
    matchId: string;
    status: string;
    createdAt: string;
    chatOpenedAt: string | null;
    closesAt: string | null;
    introWindowClosed: boolean;
    lastActivityAt: string | null;
  };
  members: MatchParticipant[];
  conversation: {
    messageCount: number;
    reciprocalExchange: boolean;
    lastMessage: {
      senderId: string;
      senderName: string;
      text: string;
      createdAt: string;
    } | null;
  };
  plan: MatchPlanSummary | null;
  dateStake: MatchStakeSummary | null;
  warmIntroLoop: WarmIntroLoopSummary | null;
  chemistryInfluence: Array<{
    memberId: string;
    memberName: string;
    counterpartId: string;
    counterpartName: string;
    eligible: boolean;
    applied: boolean;
    state: 'inactive' | 'eligible' | 'applied';
    reason:
      | 'feature_disabled'
      | 'control'
      | 'not_available'
      | 'low_signal'
      | 'outside_window'
      | 'applied';
    confidenceBucket: 'medium' | 'high' | null;
    boostBand: 'none' | 'small' | 'medium';
  }>;
  safety: {
    pairReportCount: number;
    openModerationCases: number;
  };
  queueState: ConciergeQueueState;
  followThrough: MatchFollowThroughSummary | null;
  experiments: AdminJourneyExperimentSummary[];
};

export type AdminConciergeWorkspace = {
  generatedAt: string;
  viewerAdminId: string | null;
  experiments: {
    queueStrategy: AdminJourneyExperimentSummary | null;
  };
  queue: {
    coverage: ConciergeQueueCoverage;
    bucketCounts: Record<ConciergeQueueBucket, number>;
    members: QueueMember[];
    matches: QueueMatch[];
  };
  selectedMemberId: string | null;
  selectedMatchId: string | null;
  member: MemberDossier | null;
  match: MatchDossier | null;
  actions: {
    member: {
      targetType: 'member';
      targetId: string | null;
      latestAction: ConciergeActionRecord | null;
      activeAction: ConciergeActionRecord | null;
      history: ConciergeActionRecord[];
      timeline: ConciergeActionTimelineEvent[];
    };
    match: {
      targetType: 'match';
      targetId: string | null;
      latestAction: ConciergeActionRecord | null;
      activeAction: ConciergeActionRecord | null;
      history: ConciergeActionRecord[];
      timeline: ConciergeActionTimelineEvent[];
    };
  };
};

export type ConciergeQueueCoverage = {
  totalCandidateMatches: number;
  scannedMatches: number;
  returnedMatches: number;
  returnedMembers: number;
  scanLimit: number;
  matchReturnLimit: number;
  memberReturnLimit: number;
  scanTruncated: boolean;
  returnTruncated: boolean;
};

export const conciergeQueueBucketLabels: Record<ConciergeQueueBucket, string> = {
  needs_action: 'Needs action',
  waiting_on_member: 'Waiting on member',
  needs_opener_help: 'Needs opener help',
  conversation_stalled: 'Conversation stalled',
  plan_assist_ready: 'Plan assist ready',
  plan_recovery: 'Plan recovery',
  date_day_attention: 'Date-day attention',
  outcome_follow_up: 'Outcome follow-up',
  second_date_follow_up: 'Second-date follow-up',
  graceful_close_follow_up: 'Graceful close follow-up',
  safety_follow_up: 'Safety follow-up',
  resolved: 'Resolved',
  closed: 'Closed',
  safety_review: 'Safety / review',
};

export const conciergeActionStatusLabels: Record<ConciergeActionStatus, string> = {
  needs_action: 'Needs action',
  waiting_on_member: 'Waiting on member',
  resolved: 'Resolved',
  closed: 'Closed',
  safety_review: 'Safety / review',
};

export const conciergeActionTypeLabels: Record<ConciergeActionType, string> = {
  member_follow_up: 'Member follow-up',
  match_plan_support: 'Match plan support',
  post_date_follow_up: 'Post-date follow-up',
  stake_support: 'Date Stake support',
  safety_review: 'Safety review',
  internal_note: 'Internal note',
  warm_intro_packet: 'Warm intro packet',
  guided_nudge: 'Guided nudge',
};

export const conciergeActionTypeOptions = Object.keys(
  conciergeActionTypeLabels,
) as ConciergeActionType[];

export const warmIntroWorkflowStatusLabels: Record<WarmIntroWorkflowStatus, string> = {
  draft: 'Draft',
  ready: 'Ready for members',
  superseded: 'Superseded',
  archived: 'Archived',
};

export const guidedNudgeWorkflowStatusLabels: Record<GuidedNudgeWorkflowStatus, string> = {
  drafted: 'Drafted',
  copied: 'Copied',
  sent_via_existing_channel: 'Sent via existing channel',
  dismissed: 'Dismissed',
};

export type ConciergeActionabilityState =
  | 'intro_ready'
  | 'intro_pending_response'
  | 'intro_waiting_on_other_member'
  | 'opener_ready'
  | 'opener_sent_waiting'
  | 'reply_received'
  | 'early_exchange_building'
  | 'meaningful_exchange_active'
  | 'momentum_at_risk'
  | 'reengagement_ready'
  | 'planning_ready'
  | 'date_day_check_in'
  | 'date_day_recovery'
  | 'date_day_help_requested'
  | 'date_day_no_show_support'
  | 'outcome_resolution_needed'
  | 'outcome_recovery'
  | 'second_date_assist'
  | 'soft_hold_follow_up'
  | 'graceful_close_assist'
  | 'post_date_safety_follow_up'
  | 'plan_needs_confirmation'
  | 'post_plan_reflection_needed'
  | 'conversation_quiet'
  | 'conversation_closed'
  | 'hold_for_safety_review';

export type ConciergePromptFamily =
  | 'warm_intro'
  | 'opening_move_assist'
  | 'proposal_bridge'
  | 'light_plan_ask'
  | 'specific_plan_proposal'
  | 'day_of_reassurance'
  | 'running_late_recovery'
  | 'day_of_help'
  | 'no_show_support'
  | 'bridge_to_reconfirm'
  | 'different_time_suggestion'
  | 'more_chat_before_plan'
  | 'concierge_help_offer'
  | 'reply_assist'
  | 'momentum_nudge'
  | 'reengagement_assist'
  | 'plan_confirmation_nudge'
  | 'reflection_follow_up'
  | 'outcome_resolution_check_in'
  | 'outcome_recovery_support'
  | 'second_date_follow_up'
  | 'second_date_bridge'
  | 'second_date_gentle_opener'
  | 'second_date_specific_proposal'
  | 'keep_light_bridge'
  | 'soft_hold_follow_up'
  | 'graceful_close_note'
  | 'graceful_close_message'
  | 'graceful_close_support'
  | 'next_step_concierge_follow_up'
  | 'safety_support_check_in'
  | 'safety_follow_up_support';

export type ConciergeDecisionQuality =
  | 'clear_next_step'
  | 'mixed_signals'
  | 'stale_context'
  | 'safety_first'
  | 'needs_human_judgment';

export type ConciergeOperatorDraftPosture =
  | 'direct_reversible'
  | 'clarify_or_hold'
  | 'fresh_intent_check'
  | 'support_first'
  | 'soft_scaffold';

type ConciergeActionabilityCore = {
  state: ConciergeActionabilityState;
  reasonSummary: string;
  recommendedAction: string;
  suggestedPromptFamily: ConciergePromptFamily;
  priority: 'light' | 'normal' | 'high';
};

export type ConciergeActionability = ConciergeActionabilityCore & {
  chemistryContext: string | null;
  experimentContext: string | null;
  decisionQuality: ConciergeDecisionQuality;
  decisionQualitySummary: string;
  decisionQualityCaution: string | null;
  operatorDraftPosture: ConciergeOperatorDraftPosture;
  operatorDraftPostureSummary: string;
  planReadiness: PlanReadinessModel | null;
};

export type ConciergeDraft = {
  family: ConciergePromptFamily;
  title: string;
  rationale: string;
  draft: string;
};

export type MemberReliabilitySummary = {
  title: string;
  summary: string;
  bullets: string[];
};

export function findLatestConciergeActionByType(
  actions: ConciergeActionRecord[] | null | undefined,
  actionType: ConciergeActionType,
): ConciergeActionRecord | null {
  return actions?.find((action) => action.actionType === actionType) ?? null;
}

export function findLatestTimelineEvent(
  timeline: ConciergeActionTimelineEvent[] | null | undefined,
  eventType: string,
  actionId?: string | null,
): ConciergeActionTimelineEvent | null {
  return (
    timeline?.find(
      (event) => event.eventType === eventType && (!actionId || event.actionId === actionId),
    ) ?? null
  );
}

export const promptFamilyLabels: Record<ConciergePromptFamily, string> = {
  warm_intro: 'Warm intro',
  opening_move_assist: 'Opening-move assist',
  proposal_bridge: 'Proposal bridge',
  light_plan_ask: 'Light plan ask',
  specific_plan_proposal: 'Specific plan proposal',
  day_of_reassurance: 'Date-day reassurance',
  running_late_recovery: 'Running-late recovery',
  day_of_help: 'Date-day help',
  no_show_support: 'No-show support',
  bridge_to_reconfirm: 'Bridge to reconfirm',
  different_time_suggestion: 'Different-time suggestion',
  more_chat_before_plan: 'More chat before plan',
  concierge_help_offer: 'Concierge help offer',
  reply_assist: 'Reply assist',
  momentum_nudge: 'Momentum nudge',
  reengagement_assist: 'Re-engagement assist',
  plan_confirmation_nudge: 'Plan-confirmation nudge',
  reflection_follow_up: 'Reflection follow-up',
  outcome_resolution_check_in: 'Outcome-resolution check-in',
  outcome_recovery_support: 'Outcome recovery support',
  second_date_follow_up: 'Second-date follow-up',
  second_date_bridge: 'Second-date bridge',
  second_date_gentle_opener: 'Second-date gentle opener',
  second_date_specific_proposal: 'Second-date specific proposal',
  keep_light_bridge: 'Keep-it-light bridge',
  soft_hold_follow_up: 'Soft-hold follow-up',
  graceful_close_note: 'Graceful close note',
  graceful_close_message: 'Graceful close message',
  graceful_close_support: 'Graceful close support',
  next_step_concierge_follow_up: 'Next-step concierge follow-up',
  safety_support_check_in: 'Safety / support check-in',
  safety_follow_up_support: 'Safety follow-up support',
};

export const operatorDraftOverrideReasonLabels: Record<OperatorDraftOverrideReason, string> = {
  member_signal_changed: 'Member signal changed',
  safety_context: 'Safety context',
  too_early: 'Too early',
  too_pushy: 'Too pushy',
  needed_softer_tone: 'Needed softer tone',
  needed_more_direct_tone: 'Needed more direct tone',
  other: 'Other',
};

export const operatorDraftOverrideReasonOptions: OperatorDraftOverrideReason[] = [
  'member_signal_changed',
  'safety_context',
  'too_early',
  'too_pushy',
  'needed_softer_tone',
  'needed_more_direct_tone',
  'other',
];

export const operatorPromptFamilyOptions: ConciergePromptFamily[] = [
  'warm_intro',
  'opening_move_assist',
  'proposal_bridge',
  'light_plan_ask',
  'specific_plan_proposal',
  'day_of_reassurance',
  'running_late_recovery',
  'day_of_help',
  'no_show_support',
  'bridge_to_reconfirm',
  'different_time_suggestion',
  'more_chat_before_plan',
  'concierge_help_offer',
  'reply_assist',
  'momentum_nudge',
  'reengagement_assist',
  'plan_confirmation_nudge',
  'reflection_follow_up',
  'outcome_resolution_check_in',
  'outcome_recovery_support',
  'second_date_follow_up',
  'second_date_bridge',
  'second_date_gentle_opener',
  'second_date_specific_proposal',
  'keep_light_bridge',
  'soft_hold_follow_up',
  'graceful_close_note',
  'graceful_close_message',
  'graceful_close_support',
  'next_step_concierge_follow_up',
  'safety_support_check_in',
  'safety_follow_up_support',
];

function isRecentLowSafety(match: MatchDossier | null): boolean {
  return Boolean(
    match?.plan?.feedbacks.some(
      (feedback) => typeof feedback.feltSafe === 'number' && feedback.feltSafe <= 2,
    ),
  );
}

function buildChemistryContext(match: MatchDossier): string | null {
  if (!match.chemistryInfluence.length) {
    return null;
  }

  if (match.chemistryInfluence.some((entry) => entry.applied)) {
    return 'Chemistry lightly influenced at least one cached slate position here and still sits behind trust, consent, and live journey signals.';
  }

  if (match.chemistryInfluence.some((entry) => entry.state === 'eligible')) {
    return 'Chemistry was available for this match, but the bounded rerank held the baseline curated order.';
  }

  return 'Chemistry did not produce a usable rerank signal for this match, so the baseline curated order stayed intact.';
}

function formatExperimentContextKey(key: AdminJourneyExperimentKey): string {
  if (key === 'warm_intro_guidance_v1') {
    return 'warm intro';
  }
  if (key === 'conversation_reengagement_v1') {
    return 'conversation re-engagement';
  }
  if (key === 'proposal_assist_v1') {
    return 'proposal assist';
  }
  if (key === 'chemistry_rerank_v1') {
    return 'chemistry rerank';
  }
  return 'queue strategy';
}

function buildExperimentContext(match: MatchDossier): string | null {
  if (!match.experiments.length) {
    return null;
  }

  const labels = Array.from(
    new Set(match.experiments.map((experiment) => formatExperimentContextKey(experiment.key))),
  ).slice(0, 2);
  const labelText = labels.length === 1 ? labels[0] : labels.join(' and ');
  const suffix = match.experiments.length > labels.length ? ' plus other journey experiments' : '';

  return `Experiment context is present for ${labelText}${suffix}. Use it as operator-only decision context, not a member-facing score or automation trigger.`;
}

const operatorCautionStates = new Set<ConciergeActionabilityState>([
  'date_day_recovery',
  'date_day_help_requested',
  'date_day_no_show_support',
  'outcome_resolution_needed',
  'outcome_recovery',
  'soft_hold_follow_up',
  'graceful_close_assist',
  'post_plan_reflection_needed',
  'plan_needs_confirmation',
]);

function buildDecisionQuality(
  match: MatchDossier,
  actionability: ConciergeActionabilityCore,
  summary: MatchFollowThroughSummary | null,
): Pick<
  ConciergeActionability,
  'decisionQuality' | 'decisionQualitySummary' | 'decisionQualityCaution'
> {
  const safetyActive =
    actionability.state === 'hold_for_safety_review' ||
    actionability.suggestedPromptFamily === 'safety_support_check_in' ||
    actionability.suggestedPromptFamily === 'safety_follow_up_support' ||
    match.safety.pairReportCount > 0 ||
    match.safety.openModerationCases > 0 ||
    summary?.safetyActive === true ||
    match.plan?.outcomeLoop?.needsSafetyFollowUp === true ||
    match.plan?.alignmentLoop?.needsSafetyFollowUp === true ||
    match.plan?.nextStepLoop?.status === 'safety_follow_up_active';

  if (safetyActive) {
    return {
      decisionQuality: 'safety_first',
      decisionQualitySummary:
        'Safety or moderation context should drive the operator posture before any other signal.',
      decisionQualityCaution:
        'Review the safety context first; do not use chemistry, experiment, or momentum signals to revive this match.',
    };
  }

  const chemistryApplied = match.chemistryInfluence.some((entry) => entry.applied);
  const hasJourneyExperiment = match.experiments.some(
    (experiment) => experiment.key !== 'chemistry_rerank_v1',
  );
  const liveContextStale =
    summary?.stalenessBucket === 'stale' ||
    summary?.stalenessBucket === 'inactive' ||
    (!summary &&
      match.conversation.messageCount > 0 &&
      isOlderThan(match.conversation.lastMessage?.createdAt ?? match.match.lastActivityAt, 4));

  if (liveContextStale) {
    return {
      decisionQuality: 'stale_context',
      decisionQualitySummary:
        chemistryApplied || hasJourneyExperiment
          ? 'Internal chemistry or experiment context exists, but the live match signal is stale.'
          : 'The current recommendation is based on stale or inactive live match context.',
      decisionQualityCaution:
        'Confirm current member intent before nudging; live follow-through should outweigh older chemistry, experiment, or planning context.',
    };
  }

  if (chemistryApplied && !match.conversation.reciprocalExchange) {
    return {
      decisionQuality: 'mixed_signals',
      decisionQualitySummary:
        'Chemistry assist is present, but the live conversation has not shown reciprocal exchange yet.',
      decisionQualityCaution:
        'Treat chemistry as background only; prioritize the opener/help path or wait for a live reply before escalating.',
    };
  }

  if (hasJourneyExperiment && summary && operatorCautionStates.has(actionability.state)) {
    return {
      decisionQuality: 'mixed_signals',
      decisionQualitySummary:
        'Experiment context is present, but live follow-through is the stronger signal for this next action.',
      decisionQualityCaution:
        'Use the variant to understand the guidance family only; do not let it override recovery, hold, or support-first signals.',
    };
  }

  const secondDateAssist =
    actionability.state === 'second_date_assist' ||
    actionability.suggestedPromptFamily === 'second_date_follow_up' ||
    actionability.suggestedPromptFamily === 'second_date_gentle_opener' ||
    actionability.suggestedPromptFamily === 'second_date_specific_proposal' ||
    actionability.suggestedPromptFamily === 'second_date_bridge';
  const mutualSecondDateReady =
    match.plan?.alignmentLoop?.mutualSecondDateReady === true ||
    match.plan?.nextStepLoop?.alignmentStatus === 'mutual_second_date_ready';

  if (secondDateAssist && !mutualSecondDateReady) {
    return {
      decisionQuality: 'mixed_signals',
      decisionQualitySummary:
        'Second-date support is possible, but mutual next-step alignment is not fully settled.',
      decisionQualityCaution:
        'Keep the language low-pressure and do not present this as a shared green light until both sides align.',
    };
  }

  if (summary?.operatorHelpAvailable || operatorCautionStates.has(actionability.state)) {
    return {
      decisionQuality: 'needs_human_judgment',
      decisionQualitySummary:
        'The next move has a clear direction, but tone and timing still need operator judgment.',
      decisionQualityCaution:
        'Use the suggested draft as a starting point; keep the final action member-led and reversible.',
    };
  }

  return {
    decisionQuality: 'clear_next_step',
    decisionQualitySummary:
      'The current recommendation is supported by live match state and no stronger caution is active.',
    decisionQualityCaution: null,
  };
}

function calibratePromptFamilyForDecisionQuality(
  match: MatchDossier,
  actionability: ConciergeActionabilityCore,
  decision: Pick<
    ConciergeActionability,
    'decisionQuality' | 'decisionQualitySummary' | 'decisionQualityCaution'
  >,
): ConciergePromptFamily {
  const current = actionability.suggestedPromptFamily;

  if (decision.decisionQuality === 'safety_first') {
    return actionability.state === 'post_date_safety_follow_up' ||
      current === 'safety_follow_up_support'
      ? 'safety_follow_up_support'
      : 'safety_support_check_in';
  }

  if (decision.decisionQuality === 'stale_context') {
    if (match.plan && !match.plan.isPast) {
      return 'bridge_to_reconfirm';
    }
    if (
      current === 'specific_plan_proposal' ||
      current === 'light_plan_ask' ||
      current === 'proposal_bridge' ||
      current === 'momentum_nudge' ||
      current === 'plan_confirmation_nudge'
    ) {
      return 'reengagement_assist';
    }
    return current;
  }

  if (decision.decisionQuality === 'mixed_signals') {
    if (actionability.state === 'second_date_assist') {
      return 'soft_hold_follow_up';
    }
    if (
      !match.conversation.reciprocalExchange &&
      (current === 'specific_plan_proposal' ||
        current === 'light_plan_ask' ||
        current === 'proposal_bridge' ||
        current === 'plan_confirmation_nudge')
    ) {
      return match.conversation.messageCount <= 1 ? 'opening_move_assist' : 'reply_assist';
    }
    return current;
  }

  if (decision.decisionQuality === 'needs_human_judgment') {
    if (current === 'specific_plan_proposal') {
      return 'light_plan_ask';
    }
    if (
      current === 'second_date_specific_proposal' &&
      match.plan?.alignmentLoop?.mutualSecondDateReady !== true
    ) {
      return 'second_date_gentle_opener';
    }
  }

  return current;
}

function buildOperatorDraftPosture(
  decisionQuality: ConciergeDecisionQuality,
): Pick<ConciergeActionability, 'operatorDraftPosture' | 'operatorDraftPostureSummary'> {
  if (decisionQuality === 'safety_first') {
    return {
      operatorDraftPosture: 'support_first',
      operatorDraftPostureSummary:
        'Support-first: keep outreach private, member-led, and separate from any momentum or proposal language.',
    };
  }

  if (decisionQuality === 'stale_context') {
    return {
      operatorDraftPosture: 'fresh_intent_check',
      operatorDraftPostureSummary:
        'Fresh-intent check: confirm current interest or logistics before using older chemistry, experiment, or planning context.',
    };
  }

  if (decisionQuality === 'mixed_signals') {
    return {
      operatorDraftPosture: 'clarify_or_hold',
      operatorDraftPostureSummary:
        'Clarify or hold: ask for one current signal, soften the ask, or pause instead of treating the next step as settled.',
    };
  }

  if (decisionQuality === 'needs_human_judgment') {
    return {
      operatorDraftPosture: 'soft_scaffold',
      operatorDraftPostureSummary:
        'Soft scaffold: offer one reversible draft path and let the operator choose timing, wording, and whether to hold.',
    };
  }

  return {
    operatorDraftPosture: 'direct_reversible',
    operatorDraftPostureSummary:
      'Direct but reversible: use one concrete next step that is easy to accept, decline, or adjust.',
  };
}

function applyOperatorCalibration(
  match: MatchDossier,
  actionability: ConciergeActionabilityCore,
  summary: MatchFollowThroughSummary | null,
): ConciergeActionabilityCore &
  Pick<
    ConciergeActionability,
    | 'decisionQuality'
    | 'decisionQualitySummary'
    | 'decisionQualityCaution'
    | 'operatorDraftPosture'
    | 'operatorDraftPostureSummary'
  > {
  const decision = buildDecisionQuality(match, actionability, summary);
  const suggestedPromptFamily = calibratePromptFamilyForDecisionQuality(
    match,
    actionability,
    decision,
  );

  return {
    ...actionability,
    suggestedPromptFamily,
    ...decision,
    ...buildOperatorDraftPosture(decision.decisionQuality),
  };
}

function summarizeSharedFit(match: MatchDossier | null, member: MemberDossier | null): string[] {
  if (!match || match.members.length < 2) {
    return member?.relationshipProfile.summaryBullets.slice(0, 2) ?? [];
  }
  return buildWhyThisMatchBullets(
    match.members[0].snapshotSummary,
    match.members[1].snapshotSummary,
  );
}

function quietMember(match: MatchDossier): MatchParticipant | null {
  if (!match.conversation.lastMessage) {
    return match.members[0] ?? null;
  }
  return (
    match.members.find((member) => member.id !== match.conversation.lastMessage?.senderId) ?? null
  );
}

function leadMember(match: MatchDossier): MatchParticipant | null {
  if (!match.conversation.lastMessage) {
    return match.members[0] ?? null;
  }
  return (
    match.members.find((member) => member.id === match.conversation.lastMessage?.senderId) ?? null
  );
}

function isOlderThan(lastActivityAt: string | null, days: number): boolean {
  if (!lastActivityAt) {
    return false;
  }
  const parsed = new Date(lastActivityAt);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  const diffDays = (Date.now() - parsed.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= days;
}

function buildOperatorPlanReadiness(match: MatchDossier): PlanReadinessModel {
  const participantLabel =
    match.members.length >= 2
      ? `${match.members[0]?.displayName ?? 'Member'} and ${match.members[1]?.displayName ?? 'Member'}`
      : (match.members[0]?.displayName ?? 'this match');
  const messageCount = Math.max(0, match.conversation.messageCount);
  const reciprocalCount = Math.floor(messageCount / 2);
  const syntheticViewerCount = match.conversation.reciprocalExchange
    ? Math.max(1, Math.ceil(messageCount / 2))
    : messageCount > 0
      ? 1
      : 0;
  const syntheticOtherCount = match.conversation.reciprocalExchange
    ? Math.max(1, reciprocalCount)
    : 0;

  return buildPlanReadinessModel({
    partnerName: participantLabel,
    matchId: match.match.matchId,
    conversation: {
      status: match.match.status,
      createdAt: match.match.createdAt,
      chatOpenedAt: match.match.chatOpenedAt,
      introWindowClosed: match.match.introWindowClosed,
      lastMessageAt: match.conversation.lastMessage?.createdAt ?? match.match.lastActivityAt,
      lastMessageIsYou: null,
      messageCount,
      viewerMessageCount: syntheticViewerCount,
      otherMemberMessageCount: syntheticOtherCount,
    },
    warmIntro: match.warmIntroLoop
      ? {
          openerReady: match.warmIntroLoop.openerReady,
          openerSentOrChatStarted: match.warmIntroLoop.openerSentOrChatStarted,
          viewerAskedForHelp: isWarmIntroHelpRequestedStatus(match.warmIntroLoop.status),
        }
      : null,
    plan: match.plan
      ? {
          status: match.plan.status,
          isPast: match.plan.isPast,
          activity: match.plan.activity,
          venue: match.plan.venue,
          startsAt: match.plan.startsAt,
        }
      : null,
    dateStake: match.dateStake,
    paths: {
      matches: '/admin/ops',
      messages: '/admin/ops',
      stakes: '/admin/ops',
    },
  });
}

function promptFamilyFromPlanReadiness(planReadiness: PlanReadinessModel): ConciergePromptFamily {
  if (planReadiness.state === 'ready_for_specific_plan_proposal') {
    return 'specific_plan_proposal';
  }
  if (planReadiness.state === 'ready_for_light_plan_ask') {
    return 'light_plan_ask';
  }
  return 'light_plan_ask';
}

function buildFollowThroughDrivenActionability(
  match: MatchDossier,
  summary: MatchFollowThroughSummary,
  planReadiness: PlanReadinessModel,
): ConciergeActionability {
  const chemistryContext = buildChemistryContext(match);
  const experimentContext = buildExperimentContext(match);
  const finish = (actionability: ConciergeActionabilityCore): ConciergeActionability => {
    const calibrated = applyOperatorCalibration(match, actionability, summary);
    return {
      ...calibrated,
      chemistryContext,
      experimentContext,
      planReadiness,
    };
  };

  switch (summary.queueBucket) {
    case 'safety_follow_up':
      return finish({
        state: 'hold_for_safety_review',
        reasonSummary: summary.reasonSummary,
        recommendedAction: summary.recommendedActionText,
        suggestedPromptFamily: 'safety_support_check_in',
        priority: 'high',
      });
    case 'needs_opener_help':
      return finish({
        state:
          match.warmIntroLoop?.status === 'intro_pending_response'
            ? 'intro_pending_response'
            : match.warmIntroLoop?.status === 'intro_waiting_on_other_member'
              ? 'intro_waiting_on_other_member'
              : 'opener_ready',
        reasonSummary: summary.reasonSummary,
        recommendedAction: summary.recommendedActionText,
        suggestedPromptFamily: 'opening_move_assist',
        priority: summary.attentionLevel,
      });
    case 'conversation_stalled':
      return finish({
        state: 'reengagement_ready',
        reasonSummary: summary.reasonSummary,
        recommendedAction: summary.recommendedActionText,
        suggestedPromptFamily: 'reengagement_assist',
        priority: summary.attentionLevel,
      });
    case 'plan_assist_ready':
      if (
        match.plan?.responseLoop?.status === 'awaiting_my_plan_response' ||
        match.plan?.responseLoop?.status === 'plan_response_ready'
      ) {
        return finish({
          state: 'plan_needs_confirmation',
          reasonSummary: summary.reasonSummary,
          recommendedAction: summary.recommendedActionText,
          suggestedPromptFamily: 'bridge_to_reconfirm',
          priority: summary.attentionLevel,
        });
      }
      return finish({
        state: 'planning_ready',
        reasonSummary: summary.reasonSummary,
        recommendedAction: summary.recommendedActionText,
        suggestedPromptFamily: promptFamilyFromPlanReadiness(planReadiness),
        priority: summary.attentionLevel,
      });
    case 'plan_recovery':
      return finish({
        state: 'plan_needs_confirmation',
        reasonSummary: summary.reasonSummary,
        recommendedAction: summary.recommendedActionText,
        suggestedPromptFamily:
          match.plan?.responseLoop?.status === 'needs_new_time'
            ? 'different_time_suggestion'
            : match.plan?.responseLoop?.helpRequestedMemberIds.length
              ? 'concierge_help_offer'
              : match.plan?.responseLoop?.status === 'not_ready_to_confirm'
                ? 'more_chat_before_plan'
                : 'bridge_to_reconfirm',
        priority: summary.attentionLevel,
      });
    case 'date_day_attention':
      return finish({
        state:
          match.plan?.dayOfLoop?.status === 'possible_no_show_help_available'
            ? 'date_day_no_show_support'
            : match.plan?.dayOfLoop?.status === 'needs_day_of_help'
              ? 'date_day_help_requested'
              : match.plan?.dayOfLoop?.status === 'running_late_or_change_requested'
                ? 'date_day_recovery'
                : 'date_day_check_in',
        reasonSummary: summary.reasonSummary,
        recommendedAction: summary.recommendedActionText,
        suggestedPromptFamily:
          match.plan?.dayOfLoop?.status === 'possible_no_show_help_available'
            ? 'no_show_support'
            : match.plan?.dayOfLoop?.status === 'needs_day_of_help'
              ? 'day_of_help'
              : match.plan?.dayOfLoop?.status === 'running_late_or_change_requested'
                ? 'running_late_recovery'
                : 'day_of_reassurance',
        priority: summary.attentionLevel,
      });
    case 'outcome_follow_up':
      return finish({
        state:
          match.plan?.outcomeLoop?.status === 'needs_recovery' ||
          match.plan?.outcomeLoop?.status === 'plan_did_not_happen'
            ? 'outcome_recovery'
            : match.plan?.nextStepLoop?.status === 'keep_it_light_for_now' ||
                match.plan?.nextStepLoop?.status === 'waiting_on_more_time' ||
                match.plan?.alignmentLoop?.status === 'mutual_not_sure'
              ? 'soft_hold_follow_up'
              : 'outcome_resolution_needed',
        reasonSummary: summary.reasonSummary,
        recommendedAction: summary.recommendedActionText,
        suggestedPromptFamily:
          match.plan?.outcomeLoop?.status === 'needs_recovery' ||
          match.plan?.outcomeLoop?.status === 'plan_did_not_happen'
            ? 'outcome_recovery_support'
            : match.plan?.nextStepLoop?.status === 'keep_it_light_for_now' ||
                match.plan?.nextStepLoop?.status === 'waiting_on_more_time' ||
                match.plan?.alignmentLoop?.status === 'mutual_not_sure'
              ? 'soft_hold_follow_up'
              : 'outcome_resolution_check_in',
        priority: summary.attentionLevel,
      });
    case 'second_date_follow_up':
      return finish({
        state: 'second_date_assist',
        reasonSummary: summary.reasonSummary,
        recommendedAction: summary.recommendedActionText,
        suggestedPromptFamily:
          match.plan?.nextStepLoop?.status === 'ready_for_second_date_proposal'
            ? 'second_date_specific_proposal'
            : match.plan?.nextStepLoop?.status === 'second_date_possible'
              ? 'second_date_gentle_opener'
              : 'second_date_bridge',
        priority: summary.attentionLevel,
      });
    case 'graceful_close_follow_up':
      return finish({
        state: 'graceful_close_assist',
        reasonSummary: summary.reasonSummary,
        recommendedAction: summary.recommendedActionText,
        suggestedPromptFamily:
          match.plan?.nextStepLoop?.status === 'graceful_close_recommended'
            ? 'graceful_close_message'
            : 'graceful_close_support',
        priority: summary.attentionLevel,
      });
    case 'resolved':
    default:
      return finish({
        state:
          ['CLOSED', 'EXPIRED', 'ARCHIVED', 'DECLINED'].includes(
            match.match.status.toUpperCase(),
          ) ||
          (match.match.introWindowClosed && match.conversation.messageCount === 0)
            ? 'conversation_closed'
            : 'meaningful_exchange_active',
        reasonSummary: summary.reasonSummary,
        recommendedAction: summary.recommendedActionText,
        suggestedPromptFamily: 'reply_assist',
        priority: summary.attentionLevel,
      });
  }
}

export function buildConciergeActionability(
  match: MatchDossier | null,
  member: MemberDossier | null,
): ConciergeActionability | null {
  if (!match) {
    return null;
  }

  const planReadiness = buildOperatorPlanReadiness(match);
  const chemistryContext = buildChemistryContext(match);
  const experimentContext = buildExperimentContext(match);
  const finish = (actionability: ConciergeActionabilityCore): ConciergeActionability => {
    const calibrated = applyOperatorCalibration(match, actionability, null);
    return {
      ...calibrated,
      chemistryContext,
      experimentContext,
      planReadiness,
    };
  };

  if (match.followThrough) {
    return buildFollowThroughDrivenActionability(match, match.followThrough, planReadiness);
  }

  const warmIntroLoop = match.warmIntroLoop;
  const planResponseLoop = match.plan?.responseLoop ?? null;
  const dateDayLoop = match.plan?.dayOfLoop ?? null;
  const outcomeLoop = match.plan?.outcomeLoop ?? null;
  const alignmentLoop = match.plan?.alignmentLoop ?? null;
  const nextStepLoop = match.plan?.nextStepLoop ?? null;
  const lastActivityAt = match.conversation.lastMessage?.createdAt ?? match.match.lastActivityAt;
  const momentumAtRisk = isOlderThan(lastActivityAt, 2) && !isOlderThan(lastActivityAt, 4);
  const conversationCooled = isOlderThan(lastActivityAt, 4);
  const conversationClosed =
    ['CLOSED', 'EXPIRED', 'ARCHIVED', 'DECLINED'].includes(match.match.status.toUpperCase()) ||
    (match.match.introWindowClosed && match.conversation.messageCount === 0);

  if (
    match.safety.pairReportCount > 0 ||
    match.safety.openModerationCases > 0 ||
    isRecentLowSafety(match) ||
    Boolean(
      member?.flags.some(
        (flag) =>
          flag.toLowerCase().includes('moderation') || flag.toLowerCase().includes('low-safety'),
      ),
    )
  ) {
    return finish({
      state: 'hold_for_safety_review',
      reasonSummary:
        'Report, moderation, or low-safety follow-up signals are present, so this match should pause for human review before any nudge goes out.',
      recommendedAction:
        'Review the safety context first. If concierge reaches out at all, keep it to a private support check-in instead of momentum-building.',
      suggestedPromptFamily: 'safety_support_check_in',
      priority: 'high',
    });
  }

  if (conversationClosed) {
    return finish({
      state: 'conversation_closed',
      reasonSummary:
        'This match is no longer a live conversation, so operator effort should move to active threads instead of a fresh nudge.',
      recommendedAction:
        'Do not draft a momentum nudge for this thread. Leave the record descriptive and focus operator time on live conversations.',
      suggestedPromptFamily: 'reengagement_assist',
      priority: 'light',
    });
  }

  if (dateDayLoop?.status === 'possible_no_show_help_available') {
    return finish({
      state: 'date_day_no_show_support',
      reasonSummary:
        'A member saved a possible no-show signal on the live plan, so concierge should switch into support and recovery instead of nudging momentum.',
      recommendedAction:
        'Offer a private support draft that acknowledges the live no-show concern, avoids blame inflation, and helps the member decide whether to pause, document, or ask for follow-through.',
      suggestedPromptFamily: 'no_show_support',
      priority: 'high',
    });
  }

  if (dateDayLoop?.status === 'needs_day_of_help') {
    return finish({
      state: 'date_day_help_requested',
      reasonSummary:
        'A member explicitly asked concierge for same-day help, so the useful next move is a grounded recovery draft rather than a generic confirmation nudge.',
      recommendedAction:
        'Offer one calm same-day support draft that clarifies the current blocker, keeps the tone practical, and leaves room for a clean change of plan.',
      suggestedPromptFamily: 'day_of_help',
      priority: 'high',
    });
  }

  if (dateDayLoop?.status === 'running_late_or_change_requested') {
    return finish({
      state: 'date_day_recovery',
      reasonSummary:
        dateDayLoop.needsNewTimeMemberIds.length > 0
          ? 'A member said today no longer works, so the next useful move is a clean new-time recovery instead of vague reassurance.'
          : 'A same-day logistics issue is on file, so concierge should help the members recover the plan honestly without pretending timing is settled.',
      recommendedAction:
        dateDayLoop.needsNewTimeMemberIds.length > 0
          ? 'Draft one concrete recovery that suggests the simplest next time window instead of reopening the entire thread.'
          : 'Help the member acknowledge the delay, restate the best next timing signal, and keep the message easy to answer in real time.',
      suggestedPromptFamily: 'running_late_recovery',
      priority: 'high',
    });
  }

  if (dateDayLoop?.status === 'day_of_check_in_needed') {
    return finish({
      state: 'date_day_check_in',
      reasonSummary:
        'The plan is in the same-day window and at least one member still owes a live check-in, so concierge should help them ground the plan in current reality.',
      recommendedAction:
        'Use one date-day reassurance draft that makes it easy to confirm the plan is still on or name the real blocker without overexplaining.',
      suggestedPromptFamily: 'day_of_reassurance',
      priority: 'normal',
    });
  }

  if (alignmentLoop?.status === 'safety_follow_up' || outcomeLoop?.status === 'safety_follow_up') {
    return finish({
      state: 'post_date_safety_follow_up',
      reasonSummary:
        'The post-date follow-through needs a support-first posture, so concierge should avoid momentum-building and keep the next step entirely private and member-led.',
      recommendedAction:
        'Offer a private support check-in that validates the member’s concern, avoids pushing further contact, and keeps the next step entirely in their control.',
      suggestedPromptFamily: 'safety_follow_up_support',
      priority: 'high',
    });
  }

  if (nextStepLoop?.status === 'safety_follow_up_active') {
    return finish({
      state: 'post_date_safety_follow_up',
      reasonSummary:
        'The shared next-step loop is support-first, so concierge should avoid momentum-building and keep the follow-up private and member-led.',
      recommendedAction:
        'Offer a private support check-in that validates the concern, keeps the member in control, and does not push further contact.',
      suggestedPromptFamily: 'safety_follow_up_support',
      priority: 'high',
    });
  }

  if (nextStepLoop?.status === 'concierge_follow_up_available') {
    return finish({
      state: 'soft_hold_follow_up',
      reasonSummary:
        'The shared next-step loop points toward concierge help, recovery, or careful phrasing instead of a clean second-date push.',
      recommendedAction:
        'Offer one support-first follow-up that helps the member decide between recovery, pause, closure, or a slower next move without forcing certainty.',
      suggestedPromptFamily: 'next_step_concierge_follow_up',
      priority: 'high',
    });
  }

  if (nextStepLoop?.status === 'ready_for_second_date_proposal') {
    return finish({
      state: 'second_date_assist',
      reasonSummary:
        'The shared next-step loop supports a second-date ask and at least one member has already saved a private request for proposal help.',
      recommendedAction:
        'Offer one simple, specific second-date proposal that stays public, low-pressure, and easy to answer.',
      suggestedPromptFamily: 'second_date_specific_proposal',
      priority: 'normal',
    });
  }

  if (nextStepLoop?.status === 'second_date_possible') {
    return finish({
      state: 'second_date_assist',
      reasonSummary:
        'The shared next-step loop supports another date, but the ask should still stay gentle and non-assumptive.',
      recommendedAction:
        'Offer one warm second-date opener that keeps the tone easy and does not frame the next plan as already agreed.',
      suggestedPromptFamily: 'second_date_gentle_opener',
      priority: 'normal',
    });
  }

  if (
    nextStepLoop?.status === 'keep_it_light_for_now' ||
    nextStepLoop?.status === 'waiting_on_more_time'
  ) {
    return finish({
      state: 'soft_hold_follow_up',
      reasonSummary:
        nextStepLoop.status === 'waiting_on_more_time'
          ? 'The shared next-step loop says this still needs time, so the next move should leave room instead of chasing clarity.'
          : 'The shared next-step loop says a lighter bridge is more truthful than a more committed second-date push right now.',
      recommendedAction:
        'Offer one low-pressure bridge that keeps the connection easy to revisit later without forcing a yes-or-no conclusion.',
      suggestedPromptFamily: 'keep_light_bridge',
      priority: 'normal',
    });
  }

  if (nextStepLoop?.status === 'graceful_close_recommended') {
    return finish({
      state: 'graceful_close_assist',
      reasonSummary:
        'The shared next-step loop points toward a respectful close, so concierge should help the member exit clearly instead of reviving the thread.',
      recommendedAction:
        'Offer one short, respectful close message that reduces ambiguity without sounding punitive or reopening the thread.',
      suggestedPromptFamily: 'graceful_close_message',
      priority: 'normal',
    });
  }

  if (outcomeLoop?.status === 'needs_recovery' || outcomeLoop?.status === 'plan_did_not_happen') {
    return finish({
      state: 'outcome_recovery',
      reasonSummary:
        outcomeLoop.helpRequestedMemberIds.length > 0
          ? 'A member explicitly asked concierge for help after the plan window, so recovery support matters more than generic reflection copy.'
          : 'The private outcome loop says the plan did not land cleanly, so concierge should help with recovery or a clean exit instead of a second-date nudge.',
      recommendedAction:
        outcomeLoop.helpRequestedMemberIds.length > 0
          ? 'Offer one grounded support draft that helps the member explain what happened and decide whether they want recovery, pause, or closure.'
          : 'Draft one calm recovery note that names the missed plan honestly and makes the next step specific instead of vague.',
      suggestedPromptFamily: 'outcome_recovery_support',
      priority: 'high',
    });
  }

  if (
    outcomeLoop?.status === 'awaiting_my_outcome_resolution' ||
    outcomeLoop?.status === 'outcome_resolution_ready'
  ) {
    return finish({
      state: 'outcome_resolution_needed',
      reasonSummary:
        outcomeLoop.status === 'outcome_resolution_ready'
          ? 'A member already reviewed the private outcome loop and still owes a saved answer about what actually happened.'
          : 'The plan window passed, but at least one member still has not reviewed the private outcome loop.',
      recommendedAction:
        'Prompt for one private, truthful check-in that separates whether the plan happened from whether the member wants another date.',
      suggestedPromptFamily: 'outcome_resolution_check_in',
      priority: 'high',
    });
  }

  if (alignmentLoop?.status === 'mutual_second_date_ready') {
    return finish({
      state: 'second_date_assist',
      reasonSummary:
        'Both members privately landed on another-date interest, so concierge can now help bridge that into one simple, low-pressure next move.',
      recommendedAction:
        'Offer one simple second-date bridge that references the real plan outcome and makes the next invitation easy to answer without overselling certainty.',
      suggestedPromptFamily: 'second_date_bridge',
      priority: 'normal',
    });
  }

  if (
    alignmentLoop?.status === 'awaiting_other_outcome' ||
    alignmentLoop?.status === 'mutual_not_sure' ||
    alignmentLoop?.status === 'one_sided_interest' ||
    alignmentLoop?.status === 'needs_concierge_follow_up'
  ) {
    return finish({
      state: 'soft_hold_follow_up',
      reasonSummary:
        alignmentLoop.status === 'awaiting_other_outcome'
          ? 'One side still has not saved a private post-date outcome, so concierge should not present this as settled.'
          : alignmentLoop.status === 'needs_concierge_follow_up'
            ? 'The private post-date loop points toward concierge help or recovery, not a clean second-date push.'
            : alignmentLoop.status === 'one_sided_interest'
              ? 'The mutual follow-through is asymmetric, so the next move should stay low-pressure instead of reading this as a shared green light.'
              : 'Both sides are still in a soft-hold zone, so concierge should keep the next move gentle and optional.',
      recommendedAction:
        'Offer one low-pressure follow-up that keeps room for time, clarification, or a graceful pause without forcing a yes-or-no conclusion.',
      suggestedPromptFamily: 'soft_hold_follow_up',
      priority: 'normal',
    });
  }

  if (alignmentLoop?.status === 'graceful_close_ready') {
    return finish({
      state: 'graceful_close_assist',
      reasonSummary:
        'The mutual follow-through now points toward a calm close, so concierge should help the member exit clearly instead of reviving the thread.',
      recommendedAction:
        'Offer a short, respectful close note that does not over-explain and does not invite an accidental restart unless the member wants that.',
      suggestedPromptFamily: 'graceful_close_support',
      priority: 'normal',
    });
  }

  if (outcomeLoop?.status === 'interested_in_second_date') {
    return finish({
      state: 'second_date_assist',
      reasonSummary:
        'A member privately recorded interest in another date, but mutual alignment is not fully settled yet.',
      recommendedAction:
        'Keep any draft low-pressure and avoid presenting this as a confirmed mutual green light until the shared follow-through is clearer.',
      suggestedPromptFamily: 'second_date_follow_up',
      priority: 'light',
    });
  }

  if (outcomeLoop?.status === 'not_sure_yet' || outcomeLoop?.status === 'plan_happened') {
    return finish({
      state: 'outcome_resolution_needed',
      reasonSummary:
        outcomeLoop.status === 'not_sure_yet'
          ? 'The private outcome loop says the member is not sure yet, so concierge should help them keep the next step low-pressure instead of forcing a fast decision.'
          : 'The plan appears to have happened, but the next-step intent is not aligned yet across the private follow-through loop.',
      recommendedAction:
        'Offer one low-pressure check-in or draft that keeps room for either a second-date ask or a respectful pause, depending on what the member actually wants next.',
      suggestedPromptFamily: 'outcome_resolution_check_in',
      priority: 'normal',
    });
  }

  if (outcomeLoop?.status === 'graceful_close') {
    return finish({
      state: 'graceful_close_assist',
      reasonSummary:
        'The private outcome loop points toward a calm close, so concierge should help the member exit clearly instead of reviving the thread.',
      recommendedAction:
        'Offer a short, respectful close note that does not over-explain and does not invite an accidental restart unless the member wants that.',
      suggestedPromptFamily: 'graceful_close_note',
      priority: 'normal',
    });
  }

  if (match.plan?.isPast && match.plan.feedbacks.length === 0) {
    return finish({
      state: 'post_plan_reflection_needed',
      reasonSummary:
        'The scheduled plan window has passed, but neither side has a saved private reflection on file yet.',
      recommendedAction:
        'Use a low-pressure private follow-up that asks how it went without assuming the date happened or went well.',
      suggestedPromptFamily: 'reflection_follow_up',
      priority: 'high',
    });
  }

  if (planResponseLoop?.helpRequestedMemberIds.length) {
    const names = match.members
      .filter((participant) => planResponseLoop.helpRequestedMemberIds.includes(participant.id))
      .map((participant) => participant.displayName);
    return finish({
      state: 'plan_needs_confirmation',
      reasonSummary:
        names.length > 0
          ? `${names.join(' and ')} asked concierge for help before they can cleanly confirm this plan.`
          : 'A member explicitly asked concierge for plan-response help before this plan can settle.',
      recommendedAction:
        'Offer a low-pressure clarification draft that explains the current plan, leaves room for a different time, and keeps the final send decision with the member.',
      suggestedPromptFamily: 'concierge_help_offer',
      priority: 'high',
    });
  }

  if (planResponseLoop?.status === 'needs_new_time') {
    return finish({
      state: 'plan_needs_confirmation',
      reasonSummary:
        'A member said the current timing does not work, so the next useful move is a different-time suggestion rather than a generic confirmation nudge.',
      recommendedAction:
        'Help them suggest one or two easier time windows and keep the recovery message specific, public, and easy to answer.',
      suggestedPromptFamily: 'different_time_suggestion',
      priority: 'high',
    });
  }

  if (planResponseLoop?.status === 'not_ready_to_confirm') {
    return finish({
      state: 'plan_needs_confirmation',
      reasonSummary:
        'A member wants more conversation before committing to this plan, so concierge should slow the thread down instead of forcing logistics.',
      recommendedAction:
        'Draft one bridge message that acknowledges the current plan idea, keeps the tone calm, and earns one more clear exchange before asking for reconfirmation.',
      suggestedPromptFamily: 'more_chat_before_plan',
      priority: 'normal',
    });
  }

  if (
    planResponseLoop &&
    (planResponseLoop.status === 'awaiting_my_plan_response' ||
      planResponseLoop.status === 'plan_response_ready' ||
      planResponseLoop.status === 'reconfirming_plan')
  ) {
    return finish({
      state: 'plan_needs_confirmation',
      reasonSummary:
        planResponseLoop.status === 'reconfirming_plan'
          ? 'The plan changed after earlier replies, so at least one member still needs a clean reconfirmation.'
          : 'A live plan exists, but at least one member still owes a direct response before concierge can treat it as settled.',
      recommendedAction:
        'Bridge back to the current plan details, restate the concrete time and place, and make it easy to confirm, ask for a different time, or say they need more chat first.',
      suggestedPromptFamily: 'bridge_to_reconfirm',
      priority: 'high',
    });
  }

  if (match.dateStake?.status === 'authorized') {
    return finish({
      state: 'plan_needs_confirmation',
      reasonSummary:
        'The plan is already concrete and the Date Stakes trust layer is active, so concierge should focus on clean follow-through instead of reopening the fit question.',
      recommendedAction:
        'Confirm the live plan details, keep the logistics simple, and avoid adding extra friction unless the members surface a blocker.',
      suggestedPromptFamily: 'plan_confirmation_nudge',
      priority: 'normal',
    });
  }

  if (match.plan && !match.plan.isPast && match.dateStake?.status !== 'authorized') {
    return finish({
      state: 'plan_needs_confirmation',
      reasonSummary:
        'A concrete plan exists, but it still needs cleaner confirmation or trust-layer follow-through before concierge can treat it as settled.',
      recommendedAction:
        'Help them narrow to one clear time and place, or confirm the existing plan details if they are already close.',
      suggestedPromptFamily: 'plan_confirmation_nudge',
      priority: 'normal',
    });
  }

  if (warmIntroLoop) {
    if (isWarmIntroHelpRequestedStatus(warmIntroLoop.status)) {
      return finish({
        state: 'opener_ready',
        reasonSummary:
          warmIntroLoop.summary ||
          'A member explicitly asked concierge for help opening this match, so the next useful move is an assistive opener draft instead of more waiting.',
        recommendedAction:
          'Draft one low-pressure opener or reply angle, grounded in the warm intro packet, and leave the final send decision to the member.',
        suggestedPromptFamily: 'opening_move_assist',
        priority: 'high',
      });
    }

    if (
      warmIntroLoop.status === 'intro_mutual_interest' ||
      warmIntroLoop.status === 'opener_ready'
    ) {
      return finish({
        state: 'opener_ready',
        reasonSummary:
          warmIntroLoop.summary ||
          'Both members are warm enough to move forward, so the real blocker is the first opener rather than more matching analysis.',
        recommendedAction:
          'Shape one easy opening move that sounds human, reflects the shared fit, and gives the other member a simple way to answer.',
        suggestedPromptFamily: 'opening_move_assist',
        priority: 'normal',
      });
    }

    if (warmIntroLoop.status === 'intro_waiting_on_other_member') {
      return finish({
        state: 'intro_waiting_on_other_member',
        reasonSummary:
          warmIntroLoop.summary ||
          'One member is already warm and the other member still has the blocker, so concierge should hold steady instead of forcing a bigger push too early.',
        recommendedAction:
          'Leave the intro live, note who is still holding the blocker, and only prepare a light follow-up if the wait turns into a real stall.',
        suggestedPromptFamily: 'warm_intro',
        priority: 'normal',
      });
    }

    if (warmIntroLoop.status === 'intro_pending_response') {
      return finish({
        state: 'intro_pending_response',
        reasonSummary:
          warmIntroLoop.summary ||
          'The warm intro is still waiting on an initial member response, so the right move is to keep the packet clear instead of adding a separate nudge too fast.',
        recommendedAction:
          'Keep the intro packet simple and visible. Avoid drafting heavier follow-up until at least one member gives a real next-step signal.',
        suggestedPromptFamily: 'warm_intro',
        priority: 'light',
      });
    }

    if (
      (warmIntroLoop.status === 'intro_passed' || warmIntroLoop.status === 'intro_closed') &&
      match.conversation.messageCount === 0
    ) {
      return null;
    }
  }

  if (conversationCooled && match.conversation.messageCount > 0) {
    return finish({
      state: 'reengagement_ready',
      reasonSummary: planReadiness.summary,
      recommendedAction:
        'Revive the thread with one low-pressure re-open before you suggest a plan, or decide that the conversation no longer deserves operator energy.',
      suggestedPromptFamily: 'reengagement_assist',
      priority: 'normal',
    });
  }

  if (match.conversation.messageCount === 0) {
    return finish({
      state: 'intro_ready',
      reasonSummary:
        'The match exists, but no one has used the intro window yet, so concierge can make the opening move easier.',
      recommendedAction:
        'Send a concise warm intro that names the shared fit and gives them one easy way to respond.',
      suggestedPromptFamily: 'warm_intro',
      priority: 'light',
    });
  }

  if (!match.conversation.reciprocalExchange) {
    if (momentumAtRisk) {
      return finish({
        state: 'momentum_at_risk',
        reasonSummary:
          'One side already opened the thread, but the exchange is cooling before it became reciprocal.',
        recommendedAction:
          'Draft one low-pressure follow-up for the quieter side rather than escalating into a heavier planning push.',
        suggestedPromptFamily: 'momentum_nudge',
        priority: 'normal',
      });
    }
    if (
      warmIntroLoop?.status === 'opener_sent_or_chat_started' ||
      match.conversation.messageCount === 1
    ) {
      return finish({
        state: 'opener_sent_waiting',
        reasonSummary:
          'A real opener is already on the board, so the live blocker is the first reply rather than another fresh intro.',
        recommendedAction:
          'Let the thread breathe or prepare one light backup follow-up, but do not treat this like a plan-ready conversation yet.',
        suggestedPromptFamily: 'opening_move_assist',
        priority: 'light',
      });
    }
    return finish({
      state: 'reply_received',
      reasonSummary:
        'One side has replied, but the thread is still one-sided, so the useful move is a clearer answer rather than a bigger plan push.',
      recommendedAction:
        'Shape one reply-assist draft for the quieter side so the exchange becomes reciprocal before concierge pushes for planning.',
      suggestedPromptFamily: 'reply_assist',
      priority: 'light',
    });
  }

  if (planReadiness.state === 'ready_for_specific_plan_proposal') {
    return finish({
      state: 'planning_ready',
      reasonSummary: planReadiness.summary,
      recommendedAction:
        'Draft one concrete public proposal with a time window and a simple place, then keep the ask easy to accept, decline, or adjust.',
      suggestedPromptFamily: 'specific_plan_proposal',
      priority: 'high',
    });
  }

  if (planReadiness.state === 'ready_for_light_plan_ask') {
    return finish({
      state: 'planning_ready',
      reasonSummary: planReadiness.summary,
      recommendedAction:
        'Draft one low-pressure plan ask that tests readiness without sounding like a locked itinerary.',
      suggestedPromptFamily: 'light_plan_ask',
      priority: 'normal',
    });
  }

  if (planReadiness.state === 'warming_up') {
    return finish({
      state: 'meaningful_exchange_active',
      reasonSummary: planReadiness.summary,
      recommendedAction:
        'Use one better bridge message so the next move toward a plan feels earned instead of abrupt.',
      suggestedPromptFamily: 'proposal_bridge',
      priority: 'light',
    });
  }

  return finish({
    state: 'early_exchange_building',
    reasonSummary: planReadiness.summary,
    recommendedAction:
      'Keep it warm with one better question or one clearer response before you ask for a plan.',
    suggestedPromptFamily: 'proposal_bridge',
    priority: 'light',
  });
}

export function buildMemberReliabilitySummary(
  member: MemberDossier | null,
): MemberReliabilitySummary | null {
  if (!member) {
    return null;
  }

  const bullets: string[] = [];
  if (
    member.relationshipProfile.behavior.successfulDates90 >
    member.relationshipProfile.behavior.noShowOrFailedDates90
  ) {
    bullets.push('Usually follows through once plans are explicit.');
  }
  if (member.counts.cooledConversationCount >= 2) {
    bullets.push('Tends to stall before a concrete next step.');
  }
  if (
    member.recentOutcomeHighlights.some(
      (item) =>
        item.followUpInterest === 'yes' ||
        item.followUpInterest === 'maybe' ||
        (typeof item.connection === 'number' && item.connection >= 4),
    )
  ) {
    bullets.push('Has provided positive post-plan reflections.');
  }
  if (
    member.counts.reportsAgainst90 > 0 ||
    member.flags.some((flag) => flag.toLowerCase().includes('low-safety'))
  ) {
    bullets.push('Needs more safety reassurance before deeper engagement.');
  }
  if (!bullets.length) {
    bullets.push(
      'Signals are still early, so concierge should stay descriptive instead of forceful.',
    );
  }

  return {
    title: 'Private reliability / follow-through',
    summary: bullets[0],
    bullets,
  };
}

export function buildMatchFollowThroughSummary(
  match: MatchDossier | null,
): MatchFollowThroughSummary | null {
  if (!match) {
    return null;
  }

  if (match.followThrough) {
    return match.followThrough;
  }

  const reasonSummary = !match.plan
    ? 'No confirmed plan is on the books yet.'
    : match.plan.isPast && match.plan.feedbacks.length === 0
      ? 'The scheduled time passed without a saved private reflection yet.'
      : match.plan.isPast && match.plan.feedbacks.length > 0
        ? `${match.plan.feedbacks.length} private reflection(s) are already on file.`
        : 'A live plan exists and still needs clean follow-through.';

  return {
    primaryStatus: 'resolved',
    queueBucket: 'resolved',
    attentionLevel: 'light',
    recommendedAction: 'monitor_only',
    trajectory: 'This dossier does not yet include the richer follow-through summary payload.',
    currentFrictionPoint: reasonSummary,
    recommendedActionText: 'Keep the record descriptive until the richer summary is available.',
    reasonSummary,
    lastMeaningfulAt: match.match.lastActivityAt,
    lastMeaningfulEvent: match.conversation.lastMessage
      ? `Last visible thread activity came from ${match.conversation.lastMessage.senderName}.`
      : 'No visible thread activity is on file yet.',
    stalenessBucket: match.match.lastActivityAt ? 'fresh' : 'inactive',
    operatorHelpAvailable: false,
    safetyActive: match.safety.pairReportCount > 0 || match.safety.openModerationCases > 0,
    safetyFlags:
      match.safety.pairReportCount > 0 || match.safety.openModerationCases > 0
        ? ['Safety context exists and should be reviewed before any momentum nudge.']
        : [],
    trustFlags:
      match.dateStake?.status === 'authorized'
        ? ['The Date Stakes trust layer is already active.']
        : match.dateStake?.status === 'pending'
          ? ['The Date Stakes hold exists but still needs attention.']
          : [],
    bullets: [
      reasonSummary,
      match.conversation.lastMessage
        ? `Last visible thread activity came from ${match.conversation.lastMessage.senderName}.`
        : 'No visible thread activity is on file yet.',
    ],
  };
}

export function buildConciergeDraft(
  family: ConciergePromptFamily,
  match: MatchDossier | null,
  member: MemberDossier | null,
  actionability: ConciergeActionability | null,
): ConciergeDraft | null {
  if (!match) {
    return null;
  }

  const members = match.members;
  const first = members[0]?.displayName ?? 'Member';
  const second = members[1]?.displayName ?? 'Member';
  const sharedFit = summarizeSharedFit(match, member);
  const sharedLead = sharedFit[0] ?? 'their explicit profile signals look workable.';
  const quiet = quietMember(match)?.displayName ?? second;
  const lead = leadMember(match)?.displayName ?? first;
  const planLabel =
    match.plan?.activity && match.plan?.venue
      ? `${match.plan.activity} at ${match.plan.venue}`
      : match.plan?.activity
        ? match.plan.activity
        : match.plan?.venue
          ? match.plan.venue
          : 'the next step';
  const planTime = match.plan?.startsAt
    ? new Date(match.plan.startsAt).toLocaleString()
    : 'a simple public plan';

  switch (family) {
    case 'warm_intro':
      return {
        family,
        title: 'Warm intro draft',
        rationale: `Use the explicit fit first: ${sharedLead}`,
        draft: `Hi ${first} and ${second} — making a warm intro because ${sharedLead.replace(/\.$/, '').toLowerCase()}. If this feels promising, start simple: one easy question, one clear reply, and no pressure to force a plan too quickly.`,
      };
    case 'opening_move_assist': {
      const readyLabel =
        isWarmIntroHelpRequestedStatus(match.warmIntroLoop?.status)
          ? 'One member explicitly asked for help opening this match.'
          : 'Mutual interest is already on file, so the opener is the main blocker now.';
      return {
        family,
        title: 'Opening-move assist',
        rationale: actionability?.reasonSummary ?? readyLabel,
        draft: `Hi ${quiet} — you do not need a perfect opener here. A simple start is enough: “Hey ${lead}, Verami’s intro made this feel easy to answer. I’d be up for keeping this simple — what kind of first plan usually feels low-pressure for you?”`,
      };
    }
    case 'proposal_bridge':
      return {
        family,
        title: 'Proposal bridge',
        rationale:
          actionability?.planReadiness?.whyThisSuggestion ??
          actionability?.reasonSummary ??
          'The thread is warm enough to bridge toward a next step, but it still needs one more grounded turn before a proposal feels natural.',
        draft: `Hi ${quiet} — the best move here is one bridge message instead of jumping straight into logistics: “I’m enjoying this. Before we overplan it, what kind of first meet-up usually feels low-pressure and easy for you?”`,
      };
    case 'light_plan_ask':
      return {
        family,
        title: 'Light plan ask',
        rationale:
          actionability?.planReadiness?.whyThisSuggestion ??
          actionability?.reasonSummary ??
          'There is enough live exchange for one soft invite, but the ask should stay easy to answer and easy to decline.',
        draft: `Hi ${quiet} — this looks ready for one light ask: “I’d be up for keeping this simple if you are. Would a quick coffee or walk sometime this week feel easy for you?”`,
      };
    case 'specific_plan_proposal':
      return {
        family,
        title: 'Specific plan proposal',
        rationale:
          actionability?.planReadiness?.whyThisSuggestion ??
          actionability?.reasonSummary ??
          'The thread already has enough reciprocal signal to try one concrete public plan.',
        draft: `Hi ${quiet} — this looks ready for one concrete option: “I’d be up for keeping this simple if you are. Would ${planLabel} sometime around ${match.plan?.startsAt ? planTime : 'Thursday evening'} work, or is there another public option that feels easier?”`,
      };
    case 'day_of_reassurance':
      return {
        family,
        title: 'Date-day reassurance',
        rationale:
          actionability?.reasonSummary ??
          'The plan is in the same-day window, so the right nudge is one calm reality check instead of extra pressure.',
        draft: `Hi ${quiet} — a simple same-day check-in is enough here: “Still good for ${planLabel} around ${planTime}? If yes, great. If the timing shifted, feel free to say that plainly and suggest the easiest adjustment.”`,
      };
    case 'running_late_recovery':
      return {
        family,
        title: 'Running-late recovery',
        rationale:
          actionability?.reasonSummary ??
          'A same-day logistics issue is already on file, so the next move should reduce friction and make the recovery path explicit.',
        draft: `Hi ${quiet} — if the current timing for ${planLabel} slipped, try one direct recovery: “I’m still interested, but the current timing is off for me. Would ${match.plan?.startsAt ? 'later today' : 'another easy window'} feel easier, or should we pick a cleaner time?”`,
      };
    case 'day_of_help':
      return {
        family,
        title: 'Date-day help',
        rationale:
          actionability?.reasonSummary ??
          'A member asked concierge for same-day help, so the draft should lower pressure and clarify the cleanest next move.',
        draft: `Hi ${quiet} — you do not need to force today’s plan as written. A useful same-day reply can be simple: “I still want to handle this honestly, but I need to slow the logistics down for a moment. I can confirm the current plan, suggest another time, or explain the blocker more clearly — whichever is most accurate.”`,
      };
    case 'no_show_support':
      return {
        family,
        title: 'No-show support',
        rationale:
          actionability?.reasonSummary ??
          'A possible no-show signal is on file, so concierge should stay supportive and factual rather than momentum-oriented.',
        draft: `Hi ${quiet} — I’m sorry this got messy. You do not need to smooth it over right now. A grounded next step could be: “I’m marking this as a missed plan for now. If there’s a real explanation, you can share it plainly. If not, I’m going to step back.”`,
      };
    case 'bridge_to_reconfirm':
      return {
        family,
        title: 'Bridge to reconfirm',
        rationale:
          actionability?.reasonSummary ??
          'A live plan exists, but the next message needs to restate the current details and make the response path easy.',
        draft: `Hi ${quiet} — just grounding the current plan so it is easy to answer. Right now the working plan is ${planLabel} around ${planTime}. If that still works, a simple yes is enough. If the timing is off, suggest one easier option instead of starting from scratch.`,
      };
    case 'different_time_suggestion':
      return {
        family,
        title: 'Different-time suggestion',
        rationale:
          actionability?.reasonSummary ??
          'A member said the current time does not work, so the recovery move should be one concrete alternative rather than vague rescheduling.',
        draft: `Hi ${quiet} — if the current time for ${planLabel} is off, try one specific recovery instead of a generic “let’s reschedule”: “That timing is tight for me, but I’d still be open to this. Would later this week or early next week feel easier for you?”`,
      };
    case 'more_chat_before_plan':
      return {
        family,
        title: 'More chat before plan',
        rationale:
          actionability?.reasonSummary ??
          'A member is not ready to confirm yet, so the next message should earn one more warm exchange before pushing logistics.',
        draft: `Hi ${quiet} — the useful next move is not more logistics yet. Try one bridge message: “I’m still interested, I just want one more real exchange before we lock anything in. What usually makes a first plan feel easier for you?”`,
      };
    case 'concierge_help_offer':
      return {
        family,
        title: 'Concierge help offer',
        rationale:
          actionability?.reasonSummary ??
          'A member explicitly asked concierge for help, so the reply should lower pressure and clarify the easiest next step.',
        draft: `Hi ${quiet} — no pressure to force this plan as written. If it helps, we can keep the current idea simple, suggest one easier time, or slow it down for a bit more chat first. The useful next reply is just the clearest honest one, not the most enthusiastic one.`,
      };
    case 'reply_assist':
      return {
        family,
        title: 'Reply assist',
        rationale:
          actionability?.reasonSummary ??
          'The thread already has live signal, so the next draft should help the quieter side answer clearly without jumping into logistics too early.',
        draft: `Hi ${quiet} — the useful next move is one simple reply that keeps the thread moving: “That sounds easy for me too. I’d be up for keeping this simple — what kind of first plan usually feels low-pressure for you?”`,
      };
    case 'momentum_nudge':
      return {
        family,
        title: 'Momentum nudge',
        rationale:
          actionability?.reasonSummary ??
          'The thread is starting to cool, so the draft should be light, human, and easy to answer.',
        draft: `Hi ${quiet} — if you still want to keep this thread alive with ${lead}, one low-pressure follow-up is enough: “Hey, this got away from me a little. If you’re still open, I’d be up for keeping it simple and seeing what feels easiest from here.”`,
      };
    case 'plan_confirmation_nudge':
      return {
        family,
        title: 'Plan-confirmation nudge',
        rationale:
          actionability?.reasonSummary ?? 'This match looks ready for a more concrete next step.',
        draft:
          `Hi ${first} and ${second} — this looks close to a real plan. If you’re both still interested, narrow it to one public option, one time window, and one place. ${match.plan ? `Right now the working plan is ${planLabel} around ${planTime}.` : ''}`.trim(),
      };
    case 'reflection_follow_up':
      return {
        family,
        title: 'Reflection follow-up',
        rationale:
          actionability?.reasonSummary ??
          'The scheduled time passed, and the useful missing signal is the private check-in.',
        draft: `Hi ${first} and ${second} — quick private follow-up after ${planLabel}. No pressure to continue anything. I’d mainly love to know whether it happened, how it felt logistically, and whether you want help with any next step.`,
      };
    case 'outcome_resolution_check_in':
      return {
        family,
        title: 'Outcome-resolution check-in',
        rationale:
          actionability?.reasonSummary ??
          'The missing signal is the private answer about what actually happened and what the member wants next.',
        draft: `Hi ${quiet} — no pressure to land on a perfect next move right away. The useful check-in is just the truthful one: did ${planLabel} actually happen, and if it did, are you leaning toward another date, still unsure, or ready to close it out?`,
      };
    case 'outcome_recovery_support':
      return {
        family,
        title: 'Outcome recovery support',
        rationale:
          actionability?.reasonSummary ??
          'The plan did not land cleanly, so the next message should focus on recovery or closure instead of pretending momentum is intact.',
        draft: `Hi ${quiet} — if ${planLabel} did not actually happen, the useful next note is simple and honest: “I want to name this clearly so it does not stay vague. That plan did not land for me. If you want to try one cleaner next step, I’m open to that. If not, I’d rather close this out directly.”`,
      };
    case 'second_date_follow_up':
      return {
        family,
        title: 'Second-date follow-up',
        rationale:
          actionability?.reasonSummary ??
          'Private follow-through signals point toward another date, so the draft should stay clear and low-pressure.',
        draft: `Hi ${quiet} — if you want a second-date follow-up with ${lead}, keep it easy to answer: “I enjoyed meeting you and I’d be open to doing that again. If you feel the same, would another simple public plan sometime soon feel easy for you?”`,
      };
    case 'second_date_bridge':
      return {
        family,
        title: 'Second-date bridge',
        rationale:
          actionability?.reasonSummary ??
          'The mutual post-date loop supports another date, so the next draft can be slightly more confident without sounding automatic.',
        draft: `Hi ${quiet} — the useful second-date note here is warm but still easy to answer: “I liked meeting you and I’d be up for seeing you again. If another simple plan sounds good on your side too, would next week feel easier for a quick coffee, walk, or drink?”`,
      };
    case 'second_date_gentle_opener':
      return {
        family,
        title: 'Second-date gentle opener',
        rationale:
          actionability?.reasonSummary ??
          'The shared next-step loop says another date looks possible, but the ask should still stay easy and non-assumptive.',
        draft: `Hi ${quiet} — if you want a gentle second-date opener with ${lead}, keep it light: “I had a good time and I’d be open to seeing you again if it feels easy on your side too. If another simple public plan sounds good, I’d be up for that.”`,
      };
    case 'second_date_specific_proposal':
      return {
        family,
        title: 'Second-date specific proposal',
        rationale:
          actionability?.reasonSummary ??
          'The shared next-step loop supports a second-date ask and the member explicitly wants proposal help.',
        draft: `Hi ${quiet} — this is ready for one concrete option: “I had a good time meeting you and I’d be up for doing that again. Would ${planLabel} sometime around ${match.plan?.startsAt ? planTime : 'next Thursday evening'} feel easy, or is there another simple public option you’d prefer?”`,
      };
    case 'keep_light_bridge':
      return {
        family,
        title: 'Keep-it-light bridge',
        rationale:
          actionability?.reasonSummary ??
          'The shared next-step loop says a lighter bridge is more truthful than pushing for certainty right now.',
        draft: `Hi ${quiet} — if you want to keep this light with ${lead}, try: “No rush on my side. I mostly wanted to leave room for another conversation whenever it feels natural, without forcing a plan too quickly.”`,
      };
    case 'soft_hold_follow_up':
      return {
        family,
        title: 'Soft-hold follow-up',
        rationale:
          actionability?.reasonSummary ??
          'The post-date loop is not fully aligned yet, so the next draft should lower pressure rather than chase certainty.',
        draft: `Hi ${quiet} — if you want to keep this grounded without forcing it forward, try: “No rush on my side. I mostly wanted to leave room for a clear next step whenever it feels right, whether that means another conversation, a simple plan later, or just leaving it here honestly.”`,
      };
    case 'graceful_close_note':
      return {
        family,
        title: 'Graceful close note',
        rationale:
          actionability?.reasonSummary ??
          'The private outcome loop points toward a calm close, so the message should be short, respectful, and final enough to reduce ambiguity.',
        draft: `Hi ${quiet} — if you want to close this with ${lead}, a concise note is enough: “Thanks again for meeting / trying to coordinate. I’m going to leave this here rather than keep it open-ended, but I appreciate the time.”`,
      };
    case 'graceful_close_message':
      return {
        family,
        title: 'Graceful close message',
        rationale:
          actionability?.reasonSummary ??
          'The shared next-step loop points toward a calm close, so the note should be clear, respectful, and final enough to reduce ambiguity.',
        draft: `Hi ${quiet} — if you want to close this kindly with ${lead}, keep it simple: “Thanks again for the time and the conversation. I’m going to leave this here rather than stretch it out, but I appreciate the chance to connect.”`,
      };
    case 'graceful_close_support':
      return {
        family,
        title: 'Graceful close support',
        rationale:
          actionability?.reasonSummary ??
          'The mutual follow-through points toward a calm close, so the draft should reduce ambiguity without sounding punitive.',
        draft: `Hi ${quiet} — if you want a clean close with ${lead}, keep it simple: “Thanks again for the time. I’m going to leave this here rather than stretch it out, but I appreciate the conversation and wanted to be clear.”`,
      };
    case 'next_step_concierge_follow_up':
      return {
        family,
        title: 'Next-step concierge follow-up',
        rationale:
          actionability?.reasonSummary ??
          'The shared next-step loop says support, recovery, or careful phrasing is more truthful than forcing a clean decision alone.',
        draft: `Hi ${quiet} — if the next move with ${lead} feels unclear, fragile, or heavier than a normal follow-up, you do not need to force it alone. We can help you sort out whether the cleanest move is a lighter bridge, a pause, a respectful close, or a support-first check-in.`,
      };
    case 'reengagement_assist':
      return {
        family,
        title: 'Re-engagement assist',
        rationale:
          actionability?.reasonSummary ??
          'The thread cooled, so the next move should be optional, low-pressure, and easy to ignore.',
        draft: `Hi ${quiet} — if you’re still open to this match, a gentle re-open is enough: “Hey, this slipped for me. If you’re still interested, I’d be open to keeping it simple and seeing if a quick coffee or walk sometime soon feels easy.”`,
      };
    case 'safety_support_check_in':
    case 'safety_follow_up_support':
      return {
        family,
        title: 'Safety / support check-in',
        rationale:
          actionability?.reasonSummary ??
          'Safety context is present, so the outreach should stay supportive rather than momentum-building.',
        draft: `Hi ${quiet} — checking in privately after your interaction with ${lead}. No pressure to reply in detail, and no pressure to continue the thread. If anything felt off, uncomfortable, or unsafe, we can help you think through next steps and you do not need to keep engaging.`,
      };
    default:
      return null;
  }
}
