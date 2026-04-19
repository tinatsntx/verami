import { buildWhyThisMatchBullets } from "./suggestions";

export type ConciergeQueueBucket = "needs_action" | "waiting_on_member" | "resolved" | "safety_review";
export type ConciergeQueuePriority = "light" | "normal" | "high";
export type ConciergeActionTargetType = "member" | "match";
export type ConciergeActionStatus =
  | "needs_action"
  | "waiting_on_member"
  | "resolved"
  | "closed"
  | "safety_review";
export type ConciergeActionType =
  | "member_follow_up"
  | "match_plan_support"
  | "post_date_follow_up"
  | "stake_support"
  | "safety_review"
  | "internal_note"
  | "warm_intro_packet"
  | "guided_nudge";

export type WarmIntroWorkflowStatus = "draft" | "ready" | "superseded" | "archived";
export type GuidedNudgeWorkflowStatus =
  | "drafted"
  | "copied"
  | "sent_via_existing_channel"
  | "dismissed";
export type WarmIntroAudience = "member_a" | "member_b" | "both";
export type WarmIntroMemberLifecycleStatus =
  | "intro_pending_view"
  | "intro_response_needed"
  | "intro_interested"
  | "intro_need_help"
  | "intro_not_now"
  | "intro_pass"
  | "intro_archived";
export type WarmIntroResponseIntent = "interested" | "need_help" | "not_now" | "pass";
export type WarmIntroMemberSide = "member_a" | "member_b";
export type WarmIntroLoopStatus =
  | "intro_pending_response"
  | "intro_waiting_on_other_member"
  | "intro_mutual_interest"
  | "intro_help_requested"
  | "opener_ready"
  | "opener_sent_or_chat_started"
  | "intro_passed"
  | "intro_closed";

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
  notes: string | null;
  createdAt: string;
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
  membershipTier: "FREE_CORE" | "FOUNDING" | "MEMBER";
  verificationLabel: string;
  activeConversationCount: number;
  pendingPlanCount: number;
  cooledConversationCount: number;
  relatedMatchId: string | null;
  queueState: ConciergeQueueState;
  warmIntroLoop: WarmIntroLoopSummary | null;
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
  followUpInterest: "yes" | "maybe" | "no" | null;
  connection: number | null;
  logistics: number | null;
  feltSafe: number | null;
  notes: string | null;
};

export type MatchPlanSummary = {
  id: string;
  status: string;
  activity: string | null;
  venue: string | null;
  startsAt: string | null;
  isPast: boolean;
  feedbacks: MatchFeedbackSummary[];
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
  followUpInterest: "yes" | "maybe" | "no" | null;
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
    intakeStatus: "not_started" | "in_progress" | "submitted";
    membershipTier: "FREE_CORE" | "FOUNDING" | "MEMBER";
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
    band: "FOUNDATION" | "GROWING" | "HIGH_SIGNAL";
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
};

export type MatchParticipant = {
  id: string;
  displayName: string;
  email: string | null;
  age: number | null;
  city: string | null;
  state: string | null;
  membershipTier: "FREE_CORE" | "FOUNDING" | "MEMBER";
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
  safety: {
    pairReportCount: number;
    openModerationCases: number;
  };
  queueState: ConciergeQueueState;
};

export type AdminConciergeWorkspace = {
  generatedAt: string;
  viewerAdminId: string | null;
  queue: {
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
      targetType: "member";
      targetId: string | null;
      latestAction: ConciergeActionRecord | null;
      activeAction: ConciergeActionRecord | null;
      history: ConciergeActionRecord[];
      timeline: ConciergeActionTimelineEvent[];
    };
    match: {
      targetType: "match";
      targetId: string | null;
      latestAction: ConciergeActionRecord | null;
      activeAction: ConciergeActionRecord | null;
      history: ConciergeActionRecord[];
      timeline: ConciergeActionTimelineEvent[];
    };
  };
};

export const conciergeQueueBucketLabels: Record<ConciergeQueueBucket, string> = {
  needs_action: "Needs action",
  waiting_on_member: "Waiting on member",
  resolved: "Resolved",
  safety_review: "Safety / review",
};

export const conciergeActionStatusLabels: Record<ConciergeActionStatus, string> = {
  needs_action: "Needs action",
  waiting_on_member: "Waiting on member",
  resolved: "Resolved",
  closed: "Closed",
  safety_review: "Safety / review",
};

export const conciergeActionTypeLabels: Record<ConciergeActionType, string> = {
  member_follow_up: "Member follow-up",
  match_plan_support: "Match plan support",
  post_date_follow_up: "Post-date follow-up",
  stake_support: "Date Stake support",
  safety_review: "Safety review",
  internal_note: "Internal note",
  warm_intro_packet: "Warm intro packet",
  guided_nudge: "Guided nudge",
};

export const conciergeActionTypeOptions = Object.keys(
  conciergeActionTypeLabels,
) as ConciergeActionType[];

export const warmIntroWorkflowStatusLabels: Record<WarmIntroWorkflowStatus, string> = {
  draft: "Draft",
  ready: "Ready for members",
  superseded: "Superseded",
  archived: "Archived",
};

export const guidedNudgeWorkflowStatusLabels: Record<GuidedNudgeWorkflowStatus, string> = {
  drafted: "Drafted",
  copied: "Copied",
  sent_via_existing_channel: "Sent via existing channel",
  dismissed: "Dismissed",
};

export type ConciergeActionabilityState =
  | "intro_ready"
  | "intro_pending_response"
  | "intro_waiting_on_other_member"
  | "opening_move_assist"
  | "warm_handoff_follow_up"
  | "needs_warm_nudge"
  | "waiting_for_meaningful_exchange"
  | "ready_for_plan_prompt"
  | "plan_needs_confirmation"
  | "post_plan_reflection_needed"
  | "conversation_cooled_recovery_possible"
  | "hold_for_safety_review";

export type ConciergePromptFamily =
  | "warm_intro"
  | "opening_move_assist"
  | "warm_handoff_follow_up"
  | "first_message_nudge"
  | "plan_confirmation_nudge"
  | "reflection_follow_up"
  | "soft_reopen"
  | "safety_support_check_in";

export type ConciergeActionability = {
  state: ConciergeActionabilityState;
  reasonSummary: string;
  recommendedAction: string;
  suggestedPromptFamily: ConciergePromptFamily;
  priority: "light" | "normal" | "high";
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

export type MatchFollowThroughSummary = {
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
  warm_intro: "Warm intro",
  opening_move_assist: "Opening-move assist",
  warm_handoff_follow_up: "Warm handoff follow-up",
  first_message_nudge: "First-message nudge",
  plan_confirmation_nudge: "Plan-confirmation nudge",
  reflection_follow_up: "Reflection follow-up",
  soft_reopen: "Soft re-open",
  safety_support_check_in: "Safety / support check-in",
};

function isRecentLowSafety(match: MatchDossier | null): boolean {
  return Boolean(
    match?.plan?.feedbacks.some((feedback) => typeof feedback.feltSafe === "number" && feedback.feltSafe <= 2),
  );
}

function summarizeSharedFit(match: MatchDossier | null, member: MemberDossier | null): string[] {
  if (!match || match.members.length < 2) {
    return member?.relationshipProfile.summaryBullets.slice(0, 2) ?? [];
  }
  return buildWhyThisMatchBullets(match.members[0].snapshotSummary, match.members[1].snapshotSummary);
}

function quietMember(match: MatchDossier): MatchParticipant | null {
  if (!match.conversation.lastMessage) {
    return match.members[0] ?? null;
  }
  return match.members.find((member) => member.id !== match.conversation.lastMessage?.senderId) ?? null;
}

function leadMember(match: MatchDossier): MatchParticipant | null {
  if (!match.conversation.lastMessage) {
    return match.members[0] ?? null;
  }
  return match.members.find((member) => member.id === match.conversation.lastMessage?.senderId) ?? null;
}

function isCooled(lastActivityAt: string | null): boolean {
  if (!lastActivityAt) {
    return false;
  }
  const parsed = new Date(lastActivityAt);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  const diffDays = (Date.now() - parsed.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= 4;
}

export function buildConciergeActionability(match: MatchDossier | null, member: MemberDossier | null): ConciergeActionability | null {
  if (!match) {
    return null;
  }

  const warmIntroLoop = match.warmIntroLoop;

  if (
    match.safety.pairReportCount > 0 ||
    match.safety.openModerationCases > 0 ||
    isRecentLowSafety(match) ||
    Boolean(member?.flags.some((flag) => flag.toLowerCase().includes("moderation") || flag.toLowerCase().includes("low-safety")))
  ) {
    return {
      state: "hold_for_safety_review",
      reasonSummary:
        "Report, moderation, or low-safety follow-up signals are present, so this match should pause for human review before any nudge goes out.",
      recommendedAction:
        "Review the safety context first. If concierge reaches out at all, keep it to a private support check-in instead of momentum-building.",
      suggestedPromptFamily: "safety_support_check_in",
      priority: "high",
    };
  }

  if (warmIntroLoop) {
    if (warmIntroLoop.status === "intro_help_requested") {
      return {
        state: "opening_move_assist",
        reasonSummary:
          warmIntroLoop.summary ||
          "A member explicitly asked concierge for help opening this match, so the next useful move is an assistive opener draft instead of more waiting.",
        recommendedAction:
          "Draft one low-pressure opener or reply angle, grounded in the warm intro packet, and leave the final send decision to the member.",
        suggestedPromptFamily: "opening_move_assist",
        priority: "high",
      };
    }

    if (warmIntroLoop.status === "intro_mutual_interest" || warmIntroLoop.status === "opener_ready") {
      return {
        state: "opening_move_assist",
        reasonSummary:
          warmIntroLoop.summary ||
          "Both members are warm enough to move forward, so the real blocker is the first opener rather than more matching analysis.",
        recommendedAction:
          "Shape one easy opening move that sounds human, reflects the shared fit, and gives the other member a simple way to answer.",
        suggestedPromptFamily: "opening_move_assist",
        priority: "normal",
      };
    }

    if (warmIntroLoop.status === "intro_waiting_on_other_member") {
      return {
        state: "intro_waiting_on_other_member",
        reasonSummary:
          warmIntroLoop.summary ||
          "One member is already warm and the other member still has the blocker, so concierge should hold steady instead of forcing a bigger push too early.",
        recommendedAction:
          "Leave the intro live, note who is still holding the blocker, and only prepare a light follow-up if the wait turns into a real stall.",
        suggestedPromptFamily: "warm_handoff_follow_up",
        priority: "normal",
      };
    }

    if (warmIntroLoop.status === "intro_pending_response") {
      return {
        state: "intro_pending_response",
        reasonSummary:
          warmIntroLoop.summary ||
          "The warm intro is still waiting on an initial member response, so the right move is to keep the packet clear instead of adding a separate nudge too fast.",
        recommendedAction:
          "Keep the intro packet simple and visible. Avoid drafting heavier follow-up until at least one member gives a real next-step signal.",
        suggestedPromptFamily: "warm_intro",
        priority: "light",
      };
    }

    if (
      warmIntroLoop.status === "opener_sent_or_chat_started" &&
      (!match.conversation.reciprocalExchange || match.conversation.messageCount <= 2)
    ) {
      return {
        state: "warm_handoff_follow_up",
        reasonSummary:
          warmIntroLoop.summary ||
          "The intro converted into a real opener, but the thread is still early enough that concierge should help the handoff stay easy and specific.",
        recommendedAction:
          "Support the first follow-up after the opener so the new thread becomes a real exchange instead of stalling immediately after the handoff.",
        suggestedPromptFamily: "warm_handoff_follow_up",
        priority: "normal",
      };
    }

    if (
      (warmIntroLoop.status === "intro_passed" || warmIntroLoop.status === "intro_closed") &&
      match.conversation.messageCount === 0
    ) {
      return null;
    }
  }

  if (match.plan?.isPast && match.plan.feedbacks.length === 0) {
    return {
      state: "post_plan_reflection_needed",
      reasonSummary:
        "The scheduled plan window has passed, but neither side has a saved private reflection on file yet.",
      recommendedAction:
        "Use a low-pressure private follow-up that asks how it went without assuming the date happened or went well.",
      suggestedPromptFamily: "reflection_follow_up",
      priority: "high",
    };
  }

  if (match.dateStake?.status === "authorized") {
    return {
      state: "plan_needs_confirmation",
      reasonSummary:
        "The plan is already concrete and the Date Stakes trust layer is active, so concierge should focus on clean follow-through instead of reopening the fit question.",
      recommendedAction:
        "Confirm the live plan details, keep the logistics simple, and avoid adding extra friction unless the members surface a blocker.",
      suggestedPromptFamily: "plan_confirmation_nudge",
      priority: "normal",
    };
  }

  if (match.plan && !match.plan.isPast && match.dateStake?.status !== "authorized") {
    return {
      state: "plan_needs_confirmation",
      reasonSummary:
        "A concrete plan exists, but it still needs cleaner confirmation or trust-layer follow-through before concierge can treat it as settled.",
      recommendedAction:
        "Help them narrow to one clear time and place, or confirm the existing plan details if they are already close.",
      suggestedPromptFamily: "plan_confirmation_nudge",
      priority: "normal",
    };
  }

  if (!match.plan && match.conversation.reciprocalExchange) {
    return {
      state: "ready_for_plan_prompt",
      reasonSummary:
        "Both members have engaged in the thread, and there is enough reciprocal signal to try a simple public next step.",
      recommendedAction:
        "Push for one low-pressure plan with one time window and one place instead of more vague back-and-forth.",
      suggestedPromptFamily: "plan_confirmation_nudge",
      priority: "normal",
    };
  }

  if (isCooled(match.match.lastActivityAt) && match.conversation.messageCount > 0) {
    return {
      state: "conversation_cooled_recovery_possible",
      reasonSummary:
        "The thread has gone quiet long enough that the next move should be a deliberate revive-or-leave-it-alone decision.",
      recommendedAction:
        "Use a soft re-open only if the fit still looks worthwhile. Otherwise, leave the thread untouched and move on.",
      suggestedPromptFamily: "soft_reopen",
      priority: "normal",
    };
  }

  if (match.conversation.messageCount === 0) {
    return {
      state: "intro_ready",
      reasonSummary:
        "The match exists, but no one has used the intro window yet, so concierge can make the opening move easier.",
      recommendedAction:
        "Send a concise warm intro that names the shared fit and gives them one easy way to respond.",
      suggestedPromptFamily: "warm_intro",
      priority: "light",
    };
  }

  if (match.conversation.messageCount > 0 && !match.conversation.reciprocalExchange) {
    return {
      state: "needs_warm_nudge",
      reasonSummary:
        "One side has spoken, but the exchange is still one-sided, so a low-pressure nudge is better than a big planning push.",
      recommendedAction:
        "Nudge the quieter side with one simple reply angle rather than a heavier concierge intervention.",
      suggestedPromptFamily: "first_message_nudge",
      priority: "light",
    };
  }

  return {
    state: "waiting_for_meaningful_exchange",
    reasonSummary:
      "The conversation has started, but there is not enough substance yet to turn it into a real-world plan.",
    recommendedAction:
      "Keep it warm with one better question or one clearer response before you ask for a plan.",
    suggestedPromptFamily: "first_message_nudge",
    priority: "light",
  };
}

export function buildMemberReliabilitySummary(member: MemberDossier | null): MemberReliabilitySummary | null {
  if (!member) {
    return null;
  }

  const bullets: string[] = [];
  if (member.relationshipProfile.behavior.successfulDates90 > member.relationshipProfile.behavior.noShowOrFailedDates90) {
    bullets.push("Usually follows through once plans are explicit.");
  }
  if (member.counts.cooledConversationCount >= 2) {
    bullets.push("Tends to stall before a concrete next step.");
  }
  if (
    member.recentOutcomeHighlights.some(
      (item) =>
        item.followUpInterest === "yes" ||
        item.followUpInterest === "maybe" ||
        (typeof item.connection === "number" && item.connection >= 4),
    )
  ) {
    bullets.push("Has provided positive post-plan reflections.");
  }
  if (member.counts.reportsAgainst90 > 0 || member.flags.some((flag) => flag.toLowerCase().includes("low-safety"))) {
    bullets.push("Needs more safety reassurance before deeper engagement.");
  }
  if (!bullets.length) {
    bullets.push("Signals are still early, so concierge should stay descriptive instead of forceful.");
  }

  return {
    title: "Private reliability / follow-through",
    summary: bullets[0],
    bullets,
  };
}

export function buildMatchFollowThroughSummary(match: MatchDossier | null): MatchFollowThroughSummary | null {
  if (!match) {
    return null;
  }

  const bullets: string[] = [];
  if (!match.plan) {
    bullets.push("No confirmed plan is on the books yet.");
  } else if (match.plan.isPast && match.plan.feedbacks.length === 0) {
    bullets.push("The scheduled time passed without a saved private reflection yet.");
  } else if (match.plan.isPast && match.plan.feedbacks.length > 0) {
    bullets.push(`${match.plan.feedbacks.length} private reflection(s) are already on file.`);
  } else {
    bullets.push("A live plan exists and still needs clean follow-through.");
  }

  if (match.dateStake?.status === "authorized") {
    bullets.push("The Date Stakes trust layer is already active.");
  } else if (match.dateStake?.status === "pending") {
    bullets.push("The Date Stakes hold exists but still needs attention.");
  }

  if (match.conversation.lastMessage) {
    bullets.push(`Last visible thread activity came from ${match.conversation.lastMessage.senderName}.`);
  }

  if (match.safety.pairReportCount > 0 || match.safety.openModerationCases > 0) {
    bullets.push("Safety context exists and should be reviewed before any momentum nudge.");
  }

  return {
    title: "Follow-through loop",
    summary: bullets[0],
    bullets,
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
  const first = members[0]?.displayName ?? "Member";
  const second = members[1]?.displayName ?? "Member";
  const sharedFit = summarizeSharedFit(match, member);
  const sharedLead = sharedFit[0] ?? "their explicit profile signals look workable.";
  const quiet = quietMember(match)?.displayName ?? second;
  const lead = leadMember(match)?.displayName ?? first;
  const planLabel =
    match.plan?.activity && match.plan?.venue
      ? `${match.plan.activity} at ${match.plan.venue}`
      : match.plan?.activity
        ? match.plan.activity
        : match.plan?.venue
          ? match.plan.venue
          : "the next step";
  const planTime = match.plan?.startsAt ? new Date(match.plan.startsAt).toLocaleString() : "a simple public plan";

  switch (family) {
    case "warm_intro":
      return {
        family,
        title: "Warm intro draft",
        rationale: `Use the explicit fit first: ${sharedLead}`,
        draft: `Hi ${first} and ${second} — making a warm intro because ${sharedLead.replace(/\.$/, "").toLowerCase()}. If this feels promising, start simple: one easy question, one clear reply, and no pressure to force a plan too quickly.`,
      };
    case "opening_move_assist": {
      const readyLabel =
        match.warmIntroLoop?.status === "intro_help_requested"
          ? "One member explicitly asked for help opening this match."
          : "Mutual interest is already on file, so the opener is the main blocker now.";
      return {
        family,
        title: "Opening-move assist",
        rationale: actionability?.reasonSummary ?? readyLabel,
        draft: `Hi ${quiet} — you do not need a perfect opener here. A simple start is enough: “Hey ${lead}, Verami’s intro made this feel easy to answer. I’d be up for keeping this simple — what kind of first plan usually feels low-pressure for you?”`,
      };
    }
    case "warm_handoff_follow_up":
      return {
        family,
        title: "Warm handoff follow-up",
        rationale:
          actionability?.reasonSummary ??
          "The intro already turned into a real opener, so the next draft should help the early thread keep momentum without getting heavy.",
        draft: `Hi ${quiet} — the opener already did its job. The useful next step is one easy follow-up that keeps things moving: “That sounds good to me. I’m open to keeping this simple if you are — would one quick coffee or walk sometime this week feel easiest?”`,
      };
    case "first_message_nudge":
      return {
        family,
        title: "First-message nudge",
        rationale:
          actionability?.reasonSummary ??
          "The thread has motion, but it still needs one lighter response rather than a planning jump.",
        draft: `Hi ${quiet} — there looks like enough signal here to keep the thread moving with ${lead}. A good next step is one easy reply and one concrete question, rather than trying to solve the whole match in one message.`,
      };
    case "plan_confirmation_nudge":
      return {
        family,
        title: "Plan-confirmation nudge",
        rationale:
          actionability?.reasonSummary ??
          "This match looks ready for a more concrete next step.",
        draft: `Hi ${first} and ${second} — this looks close to a real plan. If you’re both still interested, narrow it to one public option, one time window, and one place. ${match.plan ? `Right now the working plan is ${planLabel} around ${planTime}.` : ""}`.trim(),
      };
    case "reflection_follow_up":
      return {
        family,
        title: "Reflection follow-up",
        rationale:
          actionability?.reasonSummary ??
          "The scheduled time passed, and the useful missing signal is the private check-in.",
        draft: `Hi ${first} and ${second} — quick private follow-up after ${planLabel}. No pressure to continue anything. I’d mainly love to know whether it happened, how it felt logistically, and whether you want help with any next step.`,
      };
    case "soft_reopen":
      return {
        family,
        title: "Soft re-open",
        rationale:
          actionability?.reasonSummary ??
          "The thread cooled, so the next move should be optional and low-pressure.",
        draft: `Hi ${quiet} — if you’re still open to this match, a low-pressure reopen is enough. Something as simple as “Hey, this got away from me. If you’re still interested, I’d be open to keeping it simple and seeing if a quick coffee sometime soon feels easy.” is usually better than overexplaining.`,
      };
    case "safety_support_check_in":
      return {
        family,
        title: "Safety / support check-in",
        rationale:
          actionability?.reasonSummary ??
          "Safety context is present, so the outreach should stay supportive rather than momentum-building.",
        draft: `Hi ${quiet} — checking in privately after your interaction with ${lead}. No pressure to reply in detail, and no pressure to continue the thread. If anything felt off, uncomfortable, or unsafe, we can help you think through next steps and you do not need to keep engaging.`,
      };
    default:
      return null;
  }
}
