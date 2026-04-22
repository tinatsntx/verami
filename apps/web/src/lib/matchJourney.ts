import type { DashboardMatchProfile, DashboardSummary } from "../api/dashboard";
import type { MatchChatMessage, MatchChatState } from "../api/matches";

export type MatchJourneyPrimaryState =
  | "new_match"
  | "conversation_ready"
  | "waiting_for_meaningful_exchange"
  | "planning_next_step"
  | "stake_pending"
  | "stake_confirmed"
  | "follow_up_needed"
  | "conversation_cooled"
  | "conversation_closed";

export type MatchJourneyFlag = "membership_required" | "verification_required" | "stake_available";

export type MatchJourneyPlanningState =
  | "new_intro"
  | "conversation_just_opened"
  | "waiting_for_first_meaningful_exchange"
  | "ready_for_next_step_planning"
  | "follow_up_needed"
  | "conversation_cooled"
  | "stake_pending"
  | "stake_confirmed"
  | "conversation_closed";

export type MatchJourneyQuickStart = {
  key: string;
  label: string;
  prompt: string;
  mode: "coach" | "comms" | "planner" | "profile";
};

export type MatchJourneyAction = {
  label: string;
  detail: string;
  href: string | null;
};

export type MatchJourneyModel = {
  primaryState: MatchJourneyPrimaryState;
  primaryLabel: string;
  title: string;
  summary: string;
  flags: MatchJourneyFlag[];
  notes: string[];
  nextAction: MatchJourneyAction | null;
  planningState: MatchJourneyPlanningState;
  planningLabel: string;
  planningTitle: string;
  planningSummary: string;
  planningAssistRecommended: boolean;
  planningQuickStarts: MatchJourneyQuickStart[];
};

type MatchJourneyPaths = {
  matches: string;
  messages: string | null;
  stakes: string | null;
  payments: string;
  verification: string;
};

export type MatchJourneyInput = {
  partnerName: string;
  matchId?: string | null;
  membership?: Pick<DashboardSummary["membership"], "tier" | "status"> | null;
  verification?: Pick<DashboardSummary["verification"], "phoneVerified" | "selfieStatus"> | null;
  thread?: {
    status?: string | null;
    introWindowClosed?: boolean;
    unread?: boolean;
    hasMessages?: boolean;
    planningEligible?: boolean;
    lastActivityAt?: string | null;
  } | null;
  chat?: Pick<MatchChatState, "youConfirmed" | "themConfirmed" | "canChat" | "windowClosed"> | null;
  messages?: Array<Pick<MatchChatMessage, "isYou">> | null;
  dateStake?: DashboardMatchProfile["dateStake"];
  paths?: Partial<MatchJourneyPaths>;
};

const DEFAULT_PATHS: MatchJourneyPaths = {
  matches: "/dashboard/matches",
  messages: "/dashboard/messages?tab=matches",
  stakes: "/dashboard/stakes",
  payments: "/dashboard/payments",
  verification: "/dashboard/verification",
};

const STALE_ACTIVITY_DAYS = 4;

function normalizeStatus(value: string | null | undefined): string {
  return (value ?? "").trim().toUpperCase();
}

function buildPaths(input: MatchJourneyInput): MatchJourneyPaths {
  const encodedMatchId = input.matchId ? encodeURIComponent(input.matchId) : null;
  const defaultMessages = encodedMatchId
    ? `${DEFAULT_PATHS.messages}&matchId=${encodedMatchId}`
    : DEFAULT_PATHS.messages;
  const defaultStakes = encodedMatchId
    ? `${DEFAULT_PATHS.stakes}?matchId=${encodedMatchId}`
    : DEFAULT_PATHS.stakes;
  const matches =
    input.paths && "matches" in input.paths
      ? input.paths.matches === undefined
        ? DEFAULT_PATHS.matches
        : input.paths.matches
      : DEFAULT_PATHS.matches;
  const messages =
    input.paths && "messages" in input.paths
      ? input.paths.messages === undefined
        ? defaultMessages
        : input.paths.messages
      : defaultMessages;
  const stakes =
    input.paths && "stakes" in input.paths
      ? input.paths.stakes === undefined
        ? defaultStakes
        : input.paths.stakes
      : defaultStakes;
  const payments =
    input.paths && "payments" in input.paths
      ? input.paths.payments === undefined
        ? DEFAULT_PATHS.payments
        : input.paths.payments
      : DEFAULT_PATHS.payments;
  const verification =
    input.paths && "verification" in input.paths
      ? input.paths.verification === undefined
        ? DEFAULT_PATHS.verification
        : input.paths.verification
      : DEFAULT_PATHS.verification;

  return {
    matches,
    messages,
    stakes,
    payments,
    verification,
  };
}

function hasReciprocalMessages(messages: Array<Pick<MatchChatMessage, "isYou">> | null | undefined): boolean {
  if (!messages?.length) {
    return false;
  }
  let sawYou = false;
  let sawOther = false;
  for (const message of messages) {
    if (message.isYou) {
      sawYou = true;
    } else {
      sawOther = true;
    }
    if (sawYou && sawOther) {
      return true;
    }
  }
  return false;
}

function isStaleActivity(value: string | null | undefined): boolean {
  if (!value) {
    return false;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  const diffDays = (Date.now() - parsed.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= STALE_ACTIVITY_DAYS;
}

function verificationBlocksPlanning(
  verification: MatchJourneyInput["verification"],
  canChat: boolean,
): boolean {
  if (!verification) {
    return false;
  }
  if (canChat) {
    return false;
  }
  if (!verification.phoneVerified) {
    return true;
  }
  return normalizeStatus(verification.selfieStatus) !== "APPROVED";
}

function membershipBlocksPlanning(membership: MatchJourneyInput["membership"]): boolean {
  if (!membership) {
    return false;
  }
  return normalizeStatus(membership.tier) === "FREE_CORE" || normalizeStatus(membership.status) === "INACTIVE";
}

function buildFlagNotes(flags: MatchJourneyFlag[]): string[] {
  return flags.map((flag) => {
    if (flag === "membership_required") {
      return "Member lanes are required before Date Stakes can start.";
    }
    if (flag === "verification_required") {
      return "Phone and selfie verification still block higher-trust planning tools.";
    }
    return "Date Stakes are available once you are ready to lock a real-world plan.";
  });
}

function buildPlanningQuickStarts(
  partnerName: string,
  planningState: MatchJourneyPlanningState,
  planningAssistRecommended: boolean,
): MatchJourneyQuickStart[] {
  switch (planningState) {
    case "conversation_just_opened":
      return [
        {
          key: "first_message",
          label: "Draft a first message",
          prompt: `Help me send the first message to ${partnerName} in a way that feels warm and easy to answer.`,
          mode: "comms",
        },
        {
          key: "easy_question",
          label: "Ask one easy question",
          prompt: `Give me one low-pressure question I can send to ${partnerName} so the conversation starts naturally.`,
          mode: "comms",
        },
      ];
    case "waiting_for_first_meaningful_exchange":
      return [
        {
          key: "warm_exchange",
          label: "Warm up the exchange",
          prompt: `Help me move the conversation with ${partnerName} from polite small talk into a more meaningful back-and-forth without forcing a date yet.`,
          mode: "comms",
        },
        {
          key: "momentum_question",
          label: "Ask a better follow-up",
          prompt: `Suggest one follow-up message I can send to ${partnerName} that creates more momentum before I suggest a plan.`,
          mode: "comms",
        },
      ];
    case "ready_for_next_step_planning":
      return [
        {
          key: "move_to_plan",
          label: "Move chat into a plan",
          prompt: `Help me move the conversation with ${partnerName} toward a simple first-date plan and a message I can send.`,
          mode: "planner",
        },
        {
          key: "first_date_idea",
          label: "Pick a first-date idea",
          prompt: `Give me two first-date ideas for ${partnerName} that feel public, low-pressure, and easy to suggest in chat.`,
          mode: "planner",
        },
        {
          key: "timing_prompt",
          label: "Suggest timing",
          prompt: `Help me suggest timing to ${partnerName} for a first date in a way that feels easy to answer.`,
          mode: "planner",
        },
      ];
    case "follow_up_needed":
      return planningAssistRecommended
        ? [
            {
              key: "reply_and_plan",
              label: "Reply and suggest a plan",
              prompt: `Help me reply to ${partnerName} and move the conversation toward a simple first-date plan without sounding pushy.`,
              mode: "planner",
            },
            {
              key: "clear_reply",
              label: "Send a clearer reply",
              prompt: `Help me send a timely reply to ${partnerName} that keeps the momentum moving.`,
              mode: "comms",
            },
          ]
        : [
            {
              key: "timely_reply",
              label: "Draft a timely reply",
              prompt: `Help me reply to ${partnerName} in a way that keeps the conversation warm and easy to continue.`,
              mode: "comms",
            },
            {
              key: "blocker_read",
              label: "Read the blocker",
              prompt: `Help me understand what might be slowing the conversation with ${partnerName} and what to do next.`,
              mode: "coach",
            },
          ];
    case "conversation_cooled":
      return [
        {
          key: "revive_or_leave",
          label: "Revive or leave it alone",
          prompt: `Help me decide whether to revive the conversation with ${partnerName} or leave it alone.`,
          mode: "coach",
        },
        {
          key: "low_pressure_nudge",
          label: "Write a low-pressure nudge",
          prompt: `Write a low-pressure nudge I can send to ${partnerName} if I decide the conversation is still worth reviving.`,
          mode: "comms",
        },
      ];
    case "stake_pending":
      return [
        {
          key: "confirm_plan_details",
          label: "Confirm the plan clearly",
          prompt: `Help me confirm the actual date details with ${partnerName} while the hold is still pending.`,
          mode: "planner",
        },
      ];
    case "stake_confirmed":
      return [
        {
          key: "follow_through_details",
          label: "Lock the follow-through details",
          prompt: `Help me confirm the time, place, and final follow-through details with ${partnerName} now that the hold is active.`,
          mode: "planner",
        },
      ];
    default:
      return [];
  }
}

function buildPlanningFields(
  partnerName: string,
  planningState: MatchJourneyPlanningState,
  planningAssistRecommended: boolean,
): Pick<
  MatchJourneyModel,
  "planningState" | "planningLabel" | "planningTitle" | "planningSummary" | "planningAssistRecommended" | "planningQuickStarts"
> {
  const base = {
    planningState,
    planningAssistRecommended,
    planningQuickStarts: buildPlanningQuickStarts(partnerName, planningState, planningAssistRecommended),
  };

  switch (planningState) {
    case "conversation_just_opened":
      return {
        ...base,
        planningLabel: "Conversation just opened",
        planningTitle: "Start with one easy exchange first",
        planningSummary: `The intro is live with ${partnerName}, so the next useful move is a message that opens the door without jumping straight to plans.`,
      };
    case "waiting_for_first_meaningful_exchange":
      return {
        ...base,
        planningLabel: "Waiting for a meaningful exchange",
        planningTitle: "Warm this up before you force a plan",
        planningSummary: `You have a live chat with ${partnerName}, but one better back-and-forth will do more than pushing toward a date too early.`,
      };
    case "ready_for_next_step_planning":
      return {
        ...base,
        planningLabel: planningAssistRecommended ? "Planning assist recommended" : "Ready for planning",
        planningTitle: "This match is ready for a concrete next step",
        planningSummary: planningAssistRecommended
          ? `The conversation with ${partnerName} is warm enough that Concierge can help you turn it into a simple plan, timing prompt, or momentum-saving follow-up.`
          : `The conversation with ${partnerName} is warm enough to move toward a simple public date instead of more idle texting.`,
      };
    case "follow_up_needed":
      return {
        ...base,
        planningLabel: "Follow-up needed",
        planningTitle: planningAssistRecommended ? "Reply now, then shape the next step" : "Reply while the chat is still warm",
        planningSummary: planningAssistRecommended
          ? `${partnerName} is waiting on you, and this is a good moment to reply in a way that naturally moves toward a real plan.`
          : `${partnerName} is waiting on you, so a timely reply matters more than polishing a perfect message.`,
      };
    case "conversation_cooled":
      return {
        ...base,
        planningLabel: "Momentum cooling",
        planningTitle: "Decide whether to revive this or leave it alone",
        planningSummary: `The conversation with ${partnerName} has gone quiet long enough that the next move should be intentional rather than automatic.`,
      };
    case "stake_pending":
      return {
        ...base,
        planningLabel: "Hold pending",
        planningTitle: "The plan is moving, but the hold still needs attention",
        planningSummary: `A Date Stake already exists for ${partnerName}, so the next step is confirming the details instead of reopening the whole conversation.`,
      };
    case "stake_confirmed":
      return {
        ...base,
        planningLabel: "Hold confirmed",
        planningTitle: "The hold is active, so follow-through matters now",
        planningSummary: `You and ${partnerName} already have a live hold. Use this moment to confirm the actual plan details and keep expectations clear.`,
      };
    case "conversation_closed":
      return {
        ...base,
        planningLabel: "Conversation closed",
        planningTitle: "This intro expired before it turned into a plan",
        planningSummary: `The first-message window with ${partnerName} is closed, so the next honest move is to focus on other live matches.`,
      };
    default:
      return {
        ...base,
        planningLabel: "Intro to review",
        planningTitle: "Review the fit before you deepen this match",
        planningSummary: `Use the fit notes, trust cues, and safety tools before you decide how much attention ${partnerName} deserves.`,
      };
  }
}

export function buildMatchJourneyModel(input: MatchJourneyInput): MatchJourneyModel {
  const paths = buildPaths(input);
  const threadStatus = normalizeStatus(input.thread?.status);
  const hasMessages = input.messages?.length ? true : Boolean(input.thread?.hasMessages);
  const reciprocalMessages = hasReciprocalMessages(input.messages);
  const introWindowClosed = Boolean(input.thread?.introWindowClosed || input.chat?.windowClosed);
  const unread = Boolean(input.thread?.unread);
  const canChat =
    typeof input.chat?.canChat === "boolean" ? input.chat.canChat : threadStatus === "CHAT_OPEN";
  const youConfirmed = Boolean(input.chat?.youConfirmed);
  const themConfirmed = Boolean(input.chat?.themConfirmed);
  const stakeStatus = normalizeStatus(input.dateStake?.status);
  const activeStake = stakeStatus === "PENDING" || stakeStatus === "AUTHORIZED";
  const planningEligible = Boolean(input.thread?.planningEligible || reciprocalMessages);
  const conversationCooled = canChat && hasMessages && !unread && isStaleActivity(input.thread?.lastActivityAt);
  const membershipRequired = membershipBlocksPlanning(input.membership);
  const verificationRequired = verificationBlocksPlanning(input.verification, canChat);
  const stakeAvailable =
    canChat &&
    !introWindowClosed &&
    planningEligible &&
    !activeStake &&
    !membershipRequired &&
    !verificationRequired;
  const planningAssistRecommended =
    canChat &&
    !introWindowClosed &&
    (planningEligible || unread || conversationCooled);

  const flags: MatchJourneyFlag[] = [];
  if (membershipRequired) {
    flags.push("membership_required");
  }
  if (verificationRequired) {
    flags.push("verification_required");
  }
  if (stakeAvailable) {
    flags.push("stake_available");
  }

  if (introWindowClosed) {
    return {
      primaryState: "conversation_closed",
      primaryLabel: "Intro closed",
      title: "This intro window is closed",
      summary: "The first-message window expired before the conversation could open.",
      flags,
      notes: buildFlagNotes(flags),
      nextAction: {
        label: "Back to matches",
        detail: "Review your current match queue and keep safety tools close on the next intro.",
        href: paths.matches,
      },
      ...buildPlanningFields(input.partnerName, "conversation_closed", false),
    };
  }

  if (stakeStatus === "AUTHORIZED") {
    return {
      primaryState: "stake_confirmed",
      primaryLabel: "Stake active",
      title: "Date Stakes are already live",
      summary: `The hold is active for ${input.partnerName}, so the next step is confirming the actual plan details and following through.`,
      flags,
      notes: buildFlagNotes(flags),
      nextAction: {
        label: "Review Date Stakes",
        detail: "Check the hold status, grace window, and any follow-through notes in one place.",
        href: paths.stakes,
      },
      ...buildPlanningFields(input.partnerName, "stake_confirmed", true),
    };
  }

  if (stakeStatus === "PENDING") {
    return {
      primaryState: "stake_pending",
      primaryLabel: "Stake pending",
      title: "Finish the hold before you lock the plan",
      summary: `A Date Stake already exists for ${input.partnerName}, but approval or follow-through is still pending.`,
      flags,
      notes: buildFlagNotes(flags),
      nextAction: {
        label: "Review Date Stakes",
        detail: "Finish approval or check the current hold state before you move the conversation forward.",
        href: paths.stakes,
      },
      ...buildPlanningFields(input.partnerName, "stake_pending", true),
    };
  }

  if (unread && hasMessages) {
    return {
      primaryState: "follow_up_needed",
      primaryLabel: "Reply needed",
      title: `${input.partnerName} is waiting on you`,
      summary: "The latest message came in from them, so the best next move is a timely reply instead of leaving the chat hanging.",
      flags,
      notes: buildFlagNotes(flags),
      nextAction: {
        label: "Reply now",
        detail: "Keep the momentum while the conversation is still warm.",
        href: paths.messages,
      },
      ...buildPlanningFields(input.partnerName, "follow_up_needed", planningAssistRecommended),
    };
  }

  if (canChat && !hasMessages) {
    return {
      primaryState: "conversation_ready",
      primaryLabel: "Chat just opened",
      title: "Say hello while the intro is still fresh",
      summary: `Chat is open with ${input.partnerName}, but no one has sent the first message yet.`,
      flags,
      notes: buildFlagNotes(flags),
      nextAction: {
        label: "Send first message",
        detail: "Open the conversation and give them something easy to answer.",
        href: paths.messages,
      },
      ...buildPlanningFields(input.partnerName, "conversation_just_opened", true),
    };
  }

  if (conversationCooled) {
    return {
      primaryState: "conversation_cooled",
      primaryLabel: "Momentum cooling",
      title: "This conversation needs an intentional nudge",
      summary: `The chat with ${input.partnerName} has gone quiet long enough that the next move should be a deliberate revive-or-leave decision.`,
      flags,
      notes: buildFlagNotes(flags),
      nextAction: {
        label: "Reopen the thread",
        detail: "Read the conversation again and decide whether to nudge it forward or leave it alone.",
        href: paths.messages,
      },
      ...buildPlanningFields(input.partnerName, "conversation_cooled", true),
    };
  }

  if (canChat && planningEligible) {
    const nextAction = membershipRequired
      ? {
          label: "Review membership lanes",
          detail: "Member lanes unlock Date Stakes once the conversation is warm enough to plan.",
          href: paths.payments,
        }
      : verificationRequired
        ? {
            label: "Finish verification",
            detail: "Clear trust blockers before you lean on higher-trust planning tools.",
            href: paths.verification,
          }
        : {
            label: "Open Date Stakes",
            detail: "Use a small refundable hold once you are ready to turn this into a real plan.",
            href: paths.stakes,
          };

    return {
      primaryState: "planning_next_step",
      primaryLabel: "Planning time",
      title: "Turn the chat into a concrete next step",
      summary: `${input.partnerName} has already engaged with you, so the best next move is a simple public plan instead of endless texting.`,
      flags,
      notes: buildFlagNotes(flags),
      nextAction,
      ...buildPlanningFields(input.partnerName, "ready_for_next_step_planning", planningAssistRecommended),
    };
  }

  if (canChat && hasMessages) {
    return {
      primaryState: "waiting_for_meaningful_exchange",
      primaryLabel: "Warm it up first",
      title: "Wait for one more meaningful exchange",
      summary: `The chat with ${input.partnerName} has started, but there is not enough mutual signal yet to jump straight into planning.`,
      flags,
      notes: buildFlagNotes(flags),
      nextAction: {
        label: "Continue conversation",
        detail: "Keep the tone easy and look for a natural opening to move toward a date.",
        href: paths.messages,
      },
      ...buildPlanningFields(input.partnerName, "waiting_for_first_meaningful_exchange", true),
    };
  }

  if (themConfirmed && !youConfirmed) {
    return {
      primaryState: "conversation_ready",
      primaryLabel: "They are ready",
      title: `${input.partnerName} already confirmed chat`,
      summary: "They are open to the intro. Confirm chat where this match was surfaced to unlock the conversation.",
      flags,
      notes: buildFlagNotes(flags),
      nextAction: {
        label: "Confirm chat from the intro view",
        detail: "Use the match controls where this intro originally surfaced to confirm chat and unlock messaging.",
        href: null,
      },
      ...buildPlanningFields(input.partnerName, "new_intro", false),
    };
  }

  if (youConfirmed && !themConfirmed) {
    return {
      primaryState: "new_match",
      primaryLabel: "Waiting on them",
      title: `You already opened the door with ${input.partnerName}`,
      summary: "You confirmed chat, and now the intro is waiting on them to opt in.",
      flags,
      notes: buildFlagNotes(flags),
      nextAction: {
        label: "Review other matches",
        detail: "Leave this intro alone for now and focus on the conversations that are already moving.",
        href: paths.matches,
      },
      ...buildPlanningFields(input.partnerName, "new_intro", false),
    };
  }

  return {
    primaryState: "new_match",
    primaryLabel: "New match",
    title: "Review the fit, then decide whether to open chat",
    summary: "Use the explainability notes, safety tools, and trust context to decide whether this intro deserves your attention.",
    flags,
    notes: buildFlagNotes(flags),
    nextAction: {
      label: "Review this intro",
      detail: "Start with why this match exists before you decide whether to engage.",
      href: paths.matches,
    },
    ...buildPlanningFields(input.partnerName, "new_intro", false),
  };
}
