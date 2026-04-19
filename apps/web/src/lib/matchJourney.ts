import type { DashboardMatchProfile, DashboardSummary } from "../api/dashboard";
import type { MatchChatMessage, MatchChatState } from "../api/matches";

export type MatchJourneyPrimaryState =
  | "new_match"
  | "conversation_ready"
  | "conversation_active"
  | "planning_next_step"
  | "stake_pending"
  | "stake_confirmed"
  | "follow_up_needed"
  | "conversation_closed";

export type MatchJourneyFlag = "membership_required" | "verification_required" | "stake_available";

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

function normalizeStatus(value: string | null | undefined): string {
  return (value ?? "").trim().toUpperCase();
}

function buildPaths(input: MatchJourneyInput): MatchJourneyPaths {
  const encodedMatchId = input.matchId ? encodeURIComponent(input.matchId) : null;
  return {
    matches: input.paths?.matches ?? DEFAULT_PATHS.matches,
    messages:
      input.paths?.messages ??
      (encodedMatchId ? `${DEFAULT_PATHS.messages}&matchId=${encodedMatchId}` : DEFAULT_PATHS.messages),
    stakes:
      input.paths?.stakes ??
      (encodedMatchId ? `${DEFAULT_PATHS.stakes}?matchId=${encodedMatchId}` : DEFAULT_PATHS.stakes),
    payments: input.paths?.payments ?? DEFAULT_PATHS.payments,
    verification: input.paths?.verification ?? DEFAULT_PATHS.verification,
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
  const membershipRequired = membershipBlocksPlanning(input.membership);
  const verificationRequired = verificationBlocksPlanning(input.verification, canChat);
  const stakeAvailable =
    canChat &&
    !introWindowClosed &&
    planningEligible &&
    !activeStake &&
    !membershipRequired &&
    !verificationRequired;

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
    };
  }

  if (canChat && !hasMessages) {
    return {
      primaryState: "conversation_ready",
      primaryLabel: "Ready to chat",
      title: "Say hello while the intro is fresh",
      summary: `Chat is open with ${input.partnerName}, but no one has sent the first message yet.`,
      flags,
      notes: buildFlagNotes(flags),
      nextAction: {
        label: "Send first message",
        detail: "Open the conversation and give them something easy to answer.",
        href: paths.messages,
      },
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
    };
  }

  if (canChat && hasMessages) {
    return {
      primaryState: "conversation_active",
      primaryLabel: "Conversation active",
      title: "Keep the momentum without forcing the plan",
      summary: `The chat with ${input.partnerName} has started, but there is not enough mutual signal yet to jump straight into planning.`,
      flags,
      notes: buildFlagNotes(flags),
      nextAction: {
        label: "Continue conversation",
        detail: "Keep the tone easy and look for a natural opening to move toward a date.",
        href: paths.messages,
      },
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
  };
}
