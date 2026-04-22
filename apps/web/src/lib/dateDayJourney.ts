import type {
  DashboardMatchPlan,
  DashboardPlanDayOfSignalKind,
  DashboardPlanDayOfState,
} from "../api/dashboard";

export type DateDayModel = {
  state: DashboardPlanDayOfState;
  label: string;
  title: string;
  summary: string;
  notes: string[];
  plan: DashboardMatchPlan;
  currentSignal: DashboardPlanDayOfSignalKind | null;
  canMarkViewed: boolean;
  canSignal: boolean;
};

type BuildDateDayModelInput = {
  partnerName: string;
  plan: DashboardMatchPlan | null;
};

function formatStateLabel(value: DashboardPlanDayOfState): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatSignalLabel(value: DashboardPlanDayOfSignalKind): string {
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

export function buildDateDayModel(input: BuildDateDayModelInput): DateDayModel | null {
  const plan = input.plan;
  const dayOf = plan?.viewerDayOf;

  if (!plan || !dayOf) {
    return null;
  }

  const planTime = formatPlanTime(plan.startsAt);
  const notes = [
    [plan.activity, plan.venue].filter(Boolean).join(" • "),
    planTime ? `Plan time: ${planTime}` : null,
    dayOf.kind ? `Latest signal: ${formatSignalLabel(dayOf.kind)}` : null,
  ].filter((value): value is string => Boolean(value));

  let title = `Date-day check-in for ${input.partnerName}`;
  let summary = "Use a same-day signal to confirm the plan still works or flag a real blocker.";

  if (dayOf.status === "plan_upcoming") {
    title = `Plan is set with ${input.partnerName}`;
    summary =
      "The plan is still upcoming. When it moves into the same-day window, you can confirm it is still on or flag a real problem.";
  } else if (dayOf.status === "day_of_check_in_needed") {
    title = `Same-day check-in is due with ${input.partnerName}`;
    summary =
      "Give one honest same-day signal so the plan is grounded in what is still true right now, not last week.";
  } else if (dayOf.status === "all_set_for_plan") {
    title = "You confirmed the plan is still on";
    summary =
      "Your same-day confirmation is saved for the current plan details. If logistics shift, you can still update that signal.";
  } else if (dayOf.status === "running_late_or_change_requested") {
    title =
      dayOf.kind === "need_new_time"
        ? "You asked for a same-day timing change"
        : "You flagged a same-day logistics issue";
    summary =
      dayOf.kind === "need_new_time"
        ? "That plan is not solid as written. The next honest move is an easier time, not vague optimism."
        : "That blocker is saved privately. Use concierge help if you need to soften the logistics without ghosting.";
  } else if (dayOf.status === "needs_day_of_help") {
    title = "You asked concierge for same-day help";
    summary =
      "Concierge can help you navigate a date-day blocker without pretending the current plan is fine as-is.";
  } else if (dayOf.status === "possible_no_show_help_available") {
    title = "You logged a possible no-show";
    summary =
      "That signal is saved privately. The next truthful step is support and follow-through, not a fake reliability score.";
  } else if (dayOf.status === "post_plan_reflection_ready") {
    title = "The plan time has passed";
    summary =
      "The date-day loop is done. The next honest move is the private follow-through check-in, not another logistics signal.";
  } else if (dayOf.status === "conversation_closed") {
    title = "This conversation is closed";
    summary = "The date-day loop is no longer active because this match is no longer live.";
  }

  return {
    state: dayOf.status,
    label: formatStateLabel(dayOf.status),
    title,
    summary,
    notes,
    plan,
    currentSignal: dayOf.kind,
    canMarkViewed: dayOf.status === "day_of_check_in_needed" && !dayOf.viewedAt,
    canSignal:
      dayOf.status !== "plan_upcoming" &&
      dayOf.status !== "conversation_closed" &&
      dayOf.status !== "post_plan_reflection_ready",
  };
}
