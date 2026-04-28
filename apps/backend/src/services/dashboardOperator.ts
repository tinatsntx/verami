import type { DashboardConciergeMode } from "./dashboardConcierge";
import type { RelationshipProfileSummary, SnapshotSummaryLike } from "./relationshipProfile";

type MatchItemLike = {
  matchId: string;
  partnerId: string | null;
  partnerName: string;
  status: string;
  introWindowClosed: boolean;
  unread: boolean;
  lastMessage: {
    id: string;
    text: string;
    createdAt: string;
  } | null;
};

export type DashboardNextBestAction = {
  key: string;
  category: "matching" | "verification" | "profile" | "assessment" | "planning" | "membership";
  title: string;
  detail: string;
  ctaLabel: string;
  ctaPath: string;
  conciergeMode: DashboardConciergeMode;
  conciergePrompt: string;
  priority: number;
};

type BuildDashboardNextBestActionsInput = {
  intakeStatus: "not_started" | "in_progress" | "submitted";
  profileReadinessPercent: number;
  membershipTier: "FREE_CORE" | "FOUNDING" | "MEMBER";
  profile: {
    displayName: string | null;
    hasBio: boolean;
    photoCount: number;
    photoLimit: number;
  };
  snapshotSummary: SnapshotSummaryLike;
  verification: {
    phoneVerified: boolean;
    selfieStatus: string;
    faceCheckStatus?: string | null;
  };
  rcfa: {
    status: string;
    interpretability: "INTERPRETABLE" | "CAUTION" | "NOT_INTERPRETABLE" | null;
    dataQualityScore: number | null;
  };
  chemistry: {
    status: string;
    hasInsights: boolean;
  };
  counts: {
    unreadMessages: number;
    newMatches: number;
  };
  matches: MatchItemLike[];
  dateStakes: {
    pendingCount: number;
    activeCount: number;
  };
  relationshipProfile: RelationshipProfileSummary;
};

function normalizeStatus(value: string | null | undefined): string {
  return (value ?? "").trim().toUpperCase();
}

function isRcfaComplete(value: string | null | undefined): boolean {
  const status = normalizeStatus(value);
  return status === "COMPLETE" || status === "COMPLETED";
}

function pushAction(
  map: Map<string, DashboardNextBestAction>,
  action: Omit<DashboardNextBestAction, "priority"> & { priority?: number },
): void {
  const candidate: DashboardNextBestAction = {
    ...action,
    priority: action.priority ?? 100,
  };
  const existing = map.get(candidate.key);
  if (!existing || candidate.priority < existing.priority) {
    map.set(candidate.key, candidate);
  }
}

export function buildDashboardNextBestActions(
  input: BuildDashboardNextBestActionsInput,
): DashboardNextBestAction[] {
  const actions = new Map<string, DashboardNextBestAction>();
  const selfieApproved = normalizeStatus(input.verification.selfieStatus) === "APPROVED";
  const faceCheckPassed = normalizeStatus(input.verification.faceCheckStatus) === "PASSED";
  const rcfaComplete = isRcfaComplete(input.rcfa.status);
  const unreadMatch = input.matches.find((item) => item.unread);
  const newChatWithoutMessage = input.matches.find(
    (item) => item.status === "chat_open" && !item.introWindowClosed && !item.lastMessage,
  );
  const activeConversation = input.matches.find(
    (item) => item.status === "chat_open" && !item.introWindowClosed && item.lastMessage,
  );
  const minimumPhotoTarget = Math.min(3, input.profile.photoLimit);
  const missingIntent = !input.snapshotSummary.relationshipIntent;
  const needsProfilePolish =
    input.profileReadinessPercent < 80 ||
    !input.profile.hasBio ||
    missingIntent ||
    input.profile.photoCount < minimumPhotoTarget;

  if (unreadMatch) {
    pushAction(actions, {
      key: "reply_to_match",
      category: "matching",
      title: `Reply to ${unreadMatch.partnerName}`,
      detail:
        input.counts.unreadMessages > 1
          ? `${input.counts.unreadMessages} conversations are waiting on you. Start with the freshest one.`
          : `${unreadMatch.partnerName} already replied. Keep the momentum while the conversation is warm.`,
      ctaLabel: "Open messages",
      ctaPath: "/dashboard/messages",
      conciergeMode: "comms",
      conciergePrompt: `Help me write the best next reply to ${unreadMatch.partnerName} and keep the conversation moving toward a date.`,
      priority: 5,
    });
  }

  if (newChatWithoutMessage) {
    pushAction(actions, {
      key: "send_first_message",
      category: "matching",
      title: `Start the chat with ${newChatWithoutMessage.partnerName}`,
      detail:
        input.counts.newMatches > 1
          ? `${input.counts.newMatches} new matches are open. Send the first message before the intro window cools off.`
          : "A mutual chat is open and waiting for the first hello.",
      ctaLabel: "Start chatting",
      ctaPath: "/dashboard/messages",
      conciergeMode: "comms",
      conciergePrompt: `Draft three first messages for ${newChatWithoutMessage.partnerName} that feel natural and make it easy to plan a date.`,
      priority: 10,
    });
  }

  if (activeConversation && input.dateStakes.pendingCount + input.dateStakes.activeCount === 0) {
    pushAction(actions, {
      key: "plan_first_date",
      category: "planning",
      title: "Turn a strong chat into a date plan",
      detail: `${activeConversation.partnerName} is already in an active conversation. Move from texting to a clear public first-date plan.`,
      ctaLabel: "Plan the date",
      ctaPath: "/dashboard/messages",
      conciergeMode: "planner",
      conciergePrompt: `Help me turn the conversation with ${activeConversation.partnerName} into a concrete first-date plan and a simple ask I can send.`,
      priority: 18,
    });
  }

  if (!input.verification.phoneVerified) {
    pushAction(actions, {
      key: "verify_phone",
      category: "verification",
      title: "Verify your phone",
      detail: "Phone verification is one of the fastest trust signals you can add to unlock safer matching.",
      ctaLabel: "Verify phone",
      ctaPath: "/dashboard/verification",
      conciergeMode: "coach",
      conciergePrompt: "Walk me through the fastest way to finish phone verification and what it changes in matching.",
      priority: 20,
    });
  }

  if (!selfieApproved) {
    pushAction(actions, {
      key: "complete_selfie",
      category: "verification",
      title: "Finish selfie verification",
      detail: "Selfie approval strengthens your trust score and improves the quality of who can see you in match drops.",
      ctaLabel: "Finish verification",
      ctaPath: "/dashboard/verification",
      conciergeMode: "coach",
      conciergePrompt: "Explain what selfie verification unlocks for my profile and help me finish it cleanly.",
      priority: 22,
    });
  }

  if (!faceCheckPassed && normalizeStatus(input.verification.faceCheckStatus) !== "OFF") {
    pushAction(actions, {
      key: "finish_face_check",
      category: "verification",
      title: "Complete Face Check",
      detail: "A passed Face Check raises trust quality and reduces friction when you move into higher-trust lanes.",
      ctaLabel: "Open verification",
      ctaPath: "/dashboard/verification",
      conciergeMode: "coach",
      conciergePrompt: "Help me understand the Face Check step and the fastest way to complete it.",
      priority: 24,
    });
  }

  if (!rcfaComplete || input.rcfa.interpretability === "NOT_INTERPRETABLE") {
    pushAction(actions, {
      key: "complete_rcfa",
      category: "assessment",
      title: rcfaComplete ? "Retake RCFA" : "Complete RCFA Quick",
      detail:
        input.rcfa.interpretability === "NOT_INTERPRETABLE"
          ? "Your last RCFA result is not usable for ranking yet. A calm retake will restore those process-fit signals."
          : "RCFA adds process-fit signals that sharpen explanations and improve match prioritization.",
      ctaLabel: rcfaComplete ? "Retake RCFA" : "Start RCFA",
      ctaPath: "/intake/rcfa",
      conciergeMode: "coach",
      conciergePrompt:
        input.rcfa.interpretability === "NOT_INTERPRETABLE"
          ? "Explain why I should retake RCFA and what I should expect before I do it."
          : "Explain how RCFA improves my matching and what to focus on before I complete it.",
      priority: 28,
    });
  } else if (input.rcfa.interpretability === "CAUTION" || (input.rcfa.dataQualityScore ?? 100) < 65) {
    pushAction(actions, {
      key: "refresh_rcfa",
      category: "assessment",
      title: "Refresh RCFA later",
      detail: "Your RCFA is usable with caution. A cleaner retake later will make those signals more reliable.",
      ctaLabel: "Review RCFA",
      ctaPath: "/intake/rcfa",
      conciergeMode: "coach",
      conciergePrompt: "Help me decide whether I should refresh RCFA now or wait until later.",
      priority: 62,
    });
  }

  if (input.intakeStatus !== "submitted") {
    pushAction(actions, {
      key: "finish_intake",
      category: "profile",
      title: "Finish profile setup",
      detail: "Complete intake so your explicit preferences and relationship intent can do more of the ranking work.",
      ctaLabel: "Continue intake",
      ctaPath: "/intake/account",
      conciergeMode: "coach",
      conciergePrompt: "Help me finish the highest-signal parts of intake first so my match quality improves quickly.",
      priority: 32,
    });
  }

  if (needsProfilePolish) {
    const detailParts: string[] = [];
    if (input.profile.photoCount < minimumPhotoTarget) {
      detailParts.push(`add at least ${minimumPhotoTarget - input.profile.photoCount} more profile photo${minimumPhotoTarget - input.profile.photoCount === 1 ? "" : "s"}`);
    }
    if (!input.profile.hasBio) {
      detailParts.push("write a clearer bio");
    }
    if (missingIntent) {
      detailParts.push("set your dating intent");
    }
    const detail =
      detailParts.length > 0
        ? `Tighten your profile before the next drop: ${detailParts.join(", ")}.`
        : "A few profile edits will move you from decent coverage to stronger match quality.";

    pushAction(actions, {
      key: "improve_profile",
      category: "profile",
      title: "Improve your profile signal",
      detail,
      ctaLabel: "Edit profile",
      ctaPath: "/dashboard/profile",
      conciergeMode: "profile",
      conciergePrompt: "Help me tighten my profile so it feels more intentional, specific, and attractive to the right matches.",
      priority: 36,
    });
  }

  if (!input.chemistry.hasInsights && input.relationshipProfile.overallScore >= 60) {
    pushAction(actions, {
      key: "enable_chemistry",
      category: "profile",
      title: "Add Chemistry signals",
      detail: "Chemistry insights are still missing, so your profile is leaning more heavily on text and behavior signals.",
      ctaLabel: "Open profile",
      ctaPath: "/dashboard/profile",
      conciergeMode: "coach",
      conciergePrompt: "Explain what Chemistry adds to matching and whether it is worth turning on for me now.",
      priority: 58,
    });
  }

  if (input.membershipTier === "FREE_CORE") {
    pushAction(actions, {
      key: "upgrade_membership",
      category: "membership",
      title: "Review member lanes",
      detail: "Member lanes speed up drops and keep concierge available once your profile is ready to convert.",
      ctaLabel: "View membership",
      ctaPath: "/dashboard/payments",
      conciergeMode: "coach",
      conciergePrompt: "Help me decide whether a member lane is worth it based on my current profile and match momentum.",
      priority: 70,
    });
  }

  return Array.from(actions.values())
    .sort((left, right) => left.priority - right.priority)
    .slice(0, 5);
}
