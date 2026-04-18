import type { DashboardSummary } from "../api/dashboard";

export type MemberJourneyStepId = "join" | "verify" | "profile" | "matches" | "plans" | "safety";
export type MemberJourneyStepStatus = "complete" | "attention" | "upcoming";

export type MemberJourneyStep = {
  id: MemberJourneyStepId;
  label: string;
  shortLabel: string;
  href: string;
  status: MemberJourneyStepStatus;
  isCurrent: boolean;
  summary: string;
};

export type MemberJourneyAction = {
  label: string;
  detail: string;
  href: string | null;
};

export type MemberJourneyModel = {
  title: string;
  summary: string;
  nextAction: MemberJourneyAction | null;
  steps: MemberJourneyStep[];
};

type MemberJourneyDefinition = {
  id: MemberJourneyStepId;
  label: string;
  shortLabel: string;
  href: string;
};

type BuildMemberJourneyOptions = {
  title: string;
  summary: string;
  currentStepId: MemberJourneyStepId;
  nextAction?: MemberJourneyAction | null;
  completedStepIds?: MemberJourneyStepId[];
  attentionStepIds?: MemberJourneyStepId[];
  customSummaries?: Partial<Record<MemberJourneyStepId, string>>;
};

const STEP_DEFINITIONS: MemberJourneyDefinition[] = [
  { id: "join", label: "Join Verami", shortLabel: "Join", href: "/launch-gate" },
  { id: "verify", label: "Verify trust basics", shortLabel: "Verify", href: "/dashboard/verification" },
  { id: "profile", label: "Build your profile", shortLabel: "Profile", href: "/dashboard/profile" },
  { id: "matches", label: "Receive curated matches", shortLabel: "Matches", href: "/dashboard/matches" },
  { id: "plans", label: "Move toward real plans", shortLabel: "Plans", href: "/dashboard/stakes" },
  { id: "safety", label: "Keep safety tools close", shortLabel: "Safety", href: "/dashboard/privacy" },
];

const DEFAULT_STEP_SUMMARIES: Record<MemberJourneyStepId, string> = {
  join: "Account access and launch eligibility come first.",
  verify: "Phone and trust checks reduce blockers before messaging opens.",
  profile: "Add enough signal that curated intros feel more intentional.",
  matches: "Review curated drops and decide who deserves your attention.",
  plans: "Turn warm conversations into real-world momentum when it fits.",
  safety: "Privacy controls, reporting, and support stay available at every step.",
};

const FALLBACK_ACTIONS: Record<MemberJourneyStepId, MemberJourneyAction> = {
  join: {
    label: "Return to launch gate",
    detail: "Check access and keep your place in line for Dallas.",
    href: "/launch-gate",
  },
  verify: {
    label: "Open verification",
    detail: "Finish the trust checks that affect matching and chat access.",
    href: "/dashboard/verification",
  },
  profile: {
    label: "Open profile",
    detail: "Add a stronger photo + intent snapshot before your next intro batch.",
    href: "/dashboard/profile",
  },
  matches: {
    label: "Review matches",
    detail: "Look at your current curated intros and decide where to lean in.",
    href: "/dashboard/matches",
  },
  plans: {
    label: "Open Date Stakes",
    detail: "Use planning tools once a conversation is warm enough to move forward.",
    href: "/dashboard/stakes",
  },
  safety: {
    label: "Open privacy and safety",
    detail: "Keep exports, deletion controls, reports, and support links close.",
    href: "/dashboard/privacy",
  },
};

function createJourneyModel({
  title,
  summary,
  currentStepId,
  nextAction = null,
  completedStepIds = [],
  attentionStepIds = [],
  customSummaries = {},
}: BuildMemberJourneyOptions): MemberJourneyModel {
  const completed = new Set<MemberJourneyStepId>(completedStepIds);
  const attention = new Set<MemberJourneyStepId>(attentionStepIds);

  return {
    title,
    summary,
    nextAction,
    steps: STEP_DEFINITIONS.map((step) => ({
      ...step,
      status: completed.has(step.id) ? "complete" : attention.has(step.id) ? "attention" : "upcoming",
      isCurrent: step.id === currentStepId,
      summary: customSummaries[step.id] ?? DEFAULT_STEP_SUMMARIES[step.id],
    })),
  };
}

function formatLaunchMode(value: string | null): string {
  if (!value) {
    return "your current access";
  }
  return value
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function deriveProfileReady(summary: DashboardSummary): boolean {
  const snapshot = summary.profile?.snapshotSummary;
  const signalCount = (snapshot?.values?.length ?? 0) + (snapshot?.interests?.length ?? 0);
  return (
    (summary.profileReadinessPercent ?? 0) >= 75 &&
    ((summary.profile?.photoCount ?? 0) > 0 || (summary.profile?.photos?.length ?? 0) > 0) &&
    Boolean(snapshot?.relationshipIntent) &&
    signalCount >= 2
  );
}

function deriveVerificationReady(summary: DashboardSummary): boolean {
  return Boolean(
    summary.verification?.phoneVerified &&
      (summary.verification?.selfieStatus === "approved" ||
        summary.verification?.faceCheck?.status === "passed" ||
        summary.relationshipProfile?.verification?.faceCheckPassed),
  );
}

function deriveMatchesReady(summary: DashboardSummary): boolean {
  return Boolean(summary.messages?.matches?.length || summary.counts?.newMatches || summary.matchDrop?.generatedAt);
}

function derivePlansReady(summary: DashboardSummary): boolean {
  return Boolean(
    summary.dateStakes?.activeCount ||
      summary.dateStakes?.pendingCount ||
      summary.relationshipProfile?.behavior?.successfulDates90 ||
      summary.messages?.matches?.some((thread) => thread.status === "chat_open" && !thread.introWindowClosed),
  );
}

function deriveSafetyReady(summary: DashboardSummary): boolean {
  return Boolean(summary.verification?.phoneVerified || (summary.relationshipProfile?.behavior?.activeDays30 ?? 0) > 0);
}

function deriveCurrentStepId(summary: DashboardSummary): MemberJourneyStepId {
  if (!deriveVerificationReady(summary)) return "verify";
  if (!deriveProfileReady(summary)) return "profile";
  if (!deriveMatchesReady(summary)) return "matches";
  if (!derivePlansReady(summary)) return "plans";
  return "safety";
}

function deriveAttentionStepIds(summary: DashboardSummary): MemberJourneyStepId[] {
  const attention: MemberJourneyStepId[] = [];

  if (!deriveVerificationReady(summary)) {
    attention.push("verify");
  } else if (!deriveProfileReady(summary)) {
    attention.push("profile");
  } else if (!deriveMatchesReady(summary)) {
    attention.push("matches");
  } else if (!derivePlansReady(summary)) {
    attention.push("plans");
  }

  if ((summary.relationshipProfile?.behavior?.reportsAgainst90 ?? 0) > 0) {
    attention.push("safety");
  }

  return attention;
}

function deriveCompletedStepIds(summary: DashboardSummary): MemberJourneyStepId[] {
  const completed: MemberJourneyStepId[] = ["join"];

  if (deriveVerificationReady(summary)) completed.push("verify");
  if (deriveProfileReady(summary)) completed.push("profile");
  if (deriveMatchesReady(summary)) completed.push("matches");
  if (derivePlansReady(summary)) completed.push("plans");
  if (deriveSafetyReady(summary)) completed.push("safety");

  return completed;
}

function deriveCustomSummaries(summary: DashboardSummary): Partial<Record<MemberJourneyStepId, string>> {
  const matchesCount = summary.messages?.matches?.length ?? 0;
  const nextDropLabel = summary.matchDrop?.nextDropAt
    ? new Date(summary.matchDrop.nextDropAt).toLocaleDateString()
    : null;
  const photoCount = summary.profile?.photoCount ?? summary.profile?.photos?.length ?? 0;
  const photoLimit = summary.profile?.photoLimit ?? photoCount;

  return {
    join: `Access is active under ${formatLaunchMode(summary.launchGate?.mode ?? null)}.`,
    verify: deriveVerificationReady(summary)
      ? "Phone and trust checks are in place, so chat gating should feel lighter."
      : summary.verification?.phoneVerified
        ? "Phone is verified. Finish selfie review or live check to remove more trust blockers."
        : "Phone verification still needs attention before some trust-gated features open.",
    profile: deriveProfileReady(summary)
      ? "Your profile has enough intent, photos, and signal for stronger curation."
      : `Intent, photos, and profile signal still need work. You currently have ${photoCount}/${photoLimit} profile photos live.`,
    matches: deriveMatchesReady(summary)
      ? matchesCount
        ? `${matchesCount} live match thread${matchesCount === 1 ? "" : "s"} are already in your queue.`
        : "Your next curated match drop is already scheduled."
      : nextDropLabel
        ? `Your next curated drop is queued for ${nextDropLabel}.`
        : "Curated intros will improve as profile and trust signals strengthen.",
    plans: derivePlansReady(summary)
      ? (summary.dateStakes?.activeCount ?? 0) || (summary.dateStakes?.pendingCount ?? 0)
        ? `Date Stakes are already active for ${(summary.dateStakes?.activeCount ?? 0) + (summary.dateStakes?.pendingCount ?? 0)} conversation${(summary.dateStakes?.activeCount ?? 0) + (summary.dateStakes?.pendingCount ?? 0) === 1 ? "" : "s"}.`
        : "Warm conversations are already moving toward real-world plans."
      : "Once a conversation warms up, move it toward a concrete plan rather than leaving it in chat limbo.",
    safety:
      (summary.relationshipProfile?.behavior?.reportsAgainst90 ?? 0) > 0
        ? "Privacy, reporting, and manual block support are live. Use them early if something feels off."
        : "Privacy exports, reporting, and support stay available without changing your matching logic.",
  };
}

export function buildDashboardMemberJourney(
  summary: DashboardSummary,
  currentStepId?: MemberJourneyStepId,
): MemberJourneyModel {
  const resolvedCurrentStepId = currentStepId ?? deriveCurrentStepId(summary);
  const nextBestAction = summary.nextBestActions?.[0];
  const nextAction = nextBestAction
    ? {
        label: nextBestAction.ctaLabel,
        detail: nextBestAction.detail,
        href: nextBestAction.ctaPath,
      }
    : FALLBACK_ACTIONS[resolvedCurrentStepId];

  return createJourneyModel({
    title: "Member journey",
    summary:
      "Verami works best when access, trust, profile signal, curated intros, real plans, and safety tools feel like one continuous flow.",
    currentStepId: resolvedCurrentStepId,
    nextAction,
    completedStepIds: deriveCompletedStepIds(summary),
    attentionStepIds: deriveAttentionStepIds(summary),
    customSummaries: deriveCustomSummaries(summary),
  });
}

export function buildStaticMemberJourney(options: BuildMemberJourneyOptions): MemberJourneyModel {
  return createJourneyModel(options);
}

export function resolveMemberJourneyStepFromPath(path: string): MemberJourneyStepId {
  if (path.startsWith("/dashboard/verification") || path.startsWith("/intake/media")) {
    return "verify";
  }
  if (path.startsWith("/dashboard/profile") || path.startsWith("/intake")) {
    return "profile";
  }
  if (path.startsWith("/dashboard/matches") || path.startsWith("/dashboard/messages") || path.startsWith("/results")) {
    return "matches";
  }
  if (path.startsWith("/dashboard/stakes") || path.startsWith("/dashboard/payments")) {
    return "plans";
  }
  if (path.startsWith("/dashboard/privacy") || path.startsWith("/settings/credentials")) {
    return "safety";
  }
  return "join";
}
