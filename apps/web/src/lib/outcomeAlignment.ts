import type {
  DashboardMatchPlan,
  DashboardOutcomeAlignmentState,
} from "../api/dashboard";

export type OutcomeAlignmentAction = {
  label: string;
  href: string;
};

export type OutcomeAlignmentModel = {
  state: DashboardOutcomeAlignmentState;
  label: string;
  title: string;
  summary: string;
  recommendedAction: string;
  notes: string[];
  primaryAction: OutcomeAlignmentAction | null;
  secondaryActions: OutcomeAlignmentAction[];
  showSafetyReminder: boolean;
};

type BuildOutcomeAlignmentModelInput = {
  partnerName: string;
  plan: DashboardMatchPlan | null;
};

function formatStateLabel(value: DashboardOutcomeAlignmentState): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatPlanTime(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function buildConciergeHref(mode: "coach" | "comms", prompt: string): string {
  return `/dashboard/messages?tab=concierge&conciergeMode=${mode}&conciergePrefill=${encodeURIComponent(prompt)}`;
}

export function buildOutcomeAlignmentModel(
  input: BuildOutcomeAlignmentModelInput,
): OutcomeAlignmentModel | null {
  const plan = input.plan;
  const alignment = plan?.outcomeAlignment ?? null;

  if (!plan || !alignment || alignment.status === "no_alignment_needed") {
    return null;
  }

  const notes = [
    [plan.activity, plan.venue].filter(Boolean).join(" • "),
    formatPlanTime(plan.startsAt) ? `Original plan: ${formatPlanTime(plan.startsAt)}` : null,
  ].filter((value): value is string => Boolean(value));

  const conciergeHelp: OutcomeAlignmentAction = {
    label: "Ask concierge for help",
    href: buildConciergeHref(
      "coach",
      `Help me choose the cleanest next step with ${input.partnerName} after our first plan. Keep it low-pressure, private, and truthful.`,
    ),
  };
  const pauseAction: OutcomeAlignmentAction = {
    label: "Pause for now",
    href: buildConciergeHref(
      "coach",
      `Help me pause this thread with ${input.partnerName} without sending the wrong signal or overexplaining.`,
    ),
  };
  const closeAction: OutcomeAlignmentAction = {
    label: "Close gracefully",
    href: buildConciergeHref(
      "comms",
      `Help me write a calm, respectful close to ${input.partnerName} that does not overexplain or reopen the thread.`,
    ),
  };
  const secondDateAction: OutcomeAlignmentAction = {
    label: "Draft second-date message",
    href: buildConciergeHref(
      "comms",
      `Help me draft a low-pressure second-date follow-up to ${input.partnerName}. Keep it grounded in the fact that the first plan already happened and do not assume they feel exactly the same.`,
    ),
  };

  const secondaryActions: OutcomeAlignmentAction[] = [];
  if (alignment.canAskConciergeHelp) {
    secondaryActions.push(conciergeHelp);
  }
  if (alignment.canPause) {
    secondaryActions.push(pauseAction);
  }
  if (alignment.canClose) {
    secondaryActions.push(closeAction);
  }

  const primaryAction = alignment.canDraftSecondDateMessage
    ? secondDateAction
    : alignment.canAskConciergeHelp
      ? conciergeHelp
      : null;

  const filteredSecondaryActions = secondaryActions.filter(
    (action) => action.href !== primaryAction?.href,
  );

  return {
    state: alignment.status,
    label: formatStateLabel(alignment.status),
    title: alignment.title,
    summary: alignment.summary,
    recommendedAction: alignment.recommendedAction,
    notes,
    primaryAction,
    secondaryActions: filteredSecondaryActions,
    showSafetyReminder: alignment.showSafetyReminder,
  };
}
