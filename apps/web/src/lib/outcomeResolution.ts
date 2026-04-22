import type {
  DashboardMatchPlan,
  DashboardOutcomeResolutionIntent,
  DashboardOutcomeResolutionState,
} from "../api/dashboard";

export type OutcomeResolutionModel = {
  state: DashboardOutcomeResolutionState;
  label: string;
  title: string;
  summary: string;
  notes: string[];
  privateNote: string;
  plan: DashboardMatchPlan;
  currentIntent: DashboardOutcomeResolutionIntent | null;
  canMarkViewed: boolean;
  canRespond: boolean;
};

type BuildOutcomeResolutionModelInput = {
  partnerName: string;
  plan: DashboardMatchPlan | null;
};

function formatStateLabel(value: DashboardOutcomeResolutionState): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatIntentLabel(value: DashboardOutcomeResolutionIntent): string {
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

export function buildOutcomeResolutionModel(
  input: BuildOutcomeResolutionModelInput,
): OutcomeResolutionModel | null {
  const plan = input.plan;
  const outcome = plan?.viewerOutcomeResolution;

  if (!plan || !outcome) {
    return null;
  }

  if (outcome.status === "no_outcome_resolution_needed") {
    return null;
  }

  const planTime = formatPlanTime(plan.startsAt);
  const notes = [
    [plan.activity, plan.venue].filter(Boolean).join(" • "),
    planTime ? `Scheduled for: ${planTime}` : null,
    outcome.intent ? `Latest outcome: ${formatIntentLabel(outcome.intent)}` : null,
  ].filter((value): value is string => Boolean(value));

  let title = `Save what actually happened with ${input.partnerName}`;
  let summary =
    "Keep this private and factual: did the plan happen, and what do you want next? This does not notify the other member.";

  if (outcome.status === "awaiting_my_outcome_resolution") {
    title = `Review the private outcome loop with ${input.partnerName}`;
    summary =
      "The scheduled plan window passed. Mark the outcome loop as reviewed before you save what actually happened and what you want next.";
  } else if (outcome.status === "outcome_resolution_ready") {
    title = `Save the real outcome with ${input.partnerName}`;
    summary =
      "Choose the closest truthful answer: it happened and you want another date, it happened and you are unsure, it did not happen, or you need help.";
  } else if (outcome.status === "interested_in_second_date") {
    title = "You saved that you are open to another date";
    summary =
      "That answer is private to you. It does not assume the other member feels the same, and you can still change it if the thread shifts.";
  } else if (outcome.status === "not_sure_yet") {
    title = "You saved that you are not sure yet";
    summary =
      "That answer is private to you. You do not need to force a faster decision before you are ready.";
  } else if (outcome.status === "graceful_close") {
    title = "You saved a private close";
    summary =
      "That answer is private to you. If you want help wording a calm closing note, concierge can help without reopening the thread for both people.";
  } else if (outcome.status === "plan_did_not_happen") {
    title = "You saved that the plan did not happen";
    summary =
      "That answer is private to you. The next move is recovery or closure, not pretending the date went ahead.";
  } else if (outcome.status === "needs_recovery") {
    title = "You asked for post-plan recovery help";
    summary =
      "That answer is private to you. Concierge can help you name what happened and decide whether to recover the thread or leave it.";
  } else if (outcome.status === "safety_follow_up") {
    title = "You saved a safety concern";
    summary =
      "That answer is private to you. Concierge and support should stay focused on your safety and follow-up options, not on reviving the match.";
  } else if (outcome.status === "plan_happened") {
    title = "The plan happened, but the next step is still open";
    summary =
      "At least one outcome signal says the date happened, but the second-date or closure path is not fully aligned yet.";
  } else if (outcome.status === "conversation_closed") {
    title = "This conversation is closed";
    summary =
      "The private outcome loop is no longer active because this match is no longer live.";
  }

  return {
    state: outcome.status,
    label: formatStateLabel(outcome.status),
    title,
    summary,
    notes,
    privateNote:
      "Private to you. Verami does not notify the other member, and this does not create a mutual second-date decision by itself.",
    plan,
    currentIntent: outcome.intent,
    canMarkViewed: outcome.status === "awaiting_my_outcome_resolution",
    canRespond:
      outcome.status !== "conversation_closed" &&
      outcome.status !== "awaiting_my_outcome_resolution",
  };
}
