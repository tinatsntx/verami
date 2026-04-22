import type {
  DashboardMatchPlan,
  DashboardPlanResponseIntent,
  DashboardPlanResponseState,
} from "../api/dashboard";

export type PlanResponseModel = {
  state: DashboardPlanResponseState;
  label: string;
  title: string;
  summary: string;
  notes: string[];
  plan: DashboardMatchPlan;
  currentIntent: DashboardPlanResponseIntent | null;
  canMarkViewed: boolean;
  canRespond: boolean;
};

type BuildPlanResponseModelInput = {
  partnerName: string;
  plan: DashboardMatchPlan | null;
};

function formatStateLabel(value: DashboardPlanResponseState): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatIntentLabel(value: DashboardPlanResponseIntent): string {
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

export function buildPlanResponseModel(
  input: BuildPlanResponseModelInput,
): PlanResponseModel | null {
  const plan = input.plan;
  const response = plan?.viewerResponse;

  if (!plan || !response) {
    return null;
  }
  const planTime = formatPlanTime(plan.startsAt);
  const notes = [
    [plan.activity, plan.venue].filter(Boolean).join(" • "),
    planTime ? `Current time: ${planTime}` : null,
    response.intent ? `Latest response: ${formatIntentLabel(response.intent)}` : null,
  ].filter((value): value is string => Boolean(value));

  let title = `Respond to the current plan with ${input.partnerName}`;
  let summary =
    "Review the current plan, then confirm it, ask for a different time, or say you want more chat first.";

  if (response.status === "awaiting_my_plan_response") {
    title = `Review the latest plan with ${input.partnerName}`;
    summary =
      "A live plan is on file, but you have not reviewed the latest version yet. Mark it as reviewed before you answer.";
  } else if (response.status === "needs_new_time") {
    title = "You asked for a different time";
    summary =
      "The next useful move is one or two easier windows, not a vague reschedule. You can still change your answer here.";
  } else if (response.status === "not_ready_to_confirm") {
    title =
      response.intent === "ask_concierge_for_help"
        ? "You asked concierge for help on this plan"
        : response.intent === "not_interested_in_this_plan"
          ? "You passed on this specific plan"
          : "You asked for more chat before this plan";
    summary =
      response.intent === "ask_concierge_for_help"
        ? "Concierge can help you clarify the next step without forcing the current plan as written."
        : response.intent === "not_interested_in_this_plan"
          ? "That answer is saved privately. You can still switch to a different response if the conversation changes."
          : "That answer is saved privately. Use a bridge message if you want to warm the thread up before logistics.";
  } else if (response.status === "reconfirming_plan") {
    title = "The plan changed after your earlier reply";
    summary =
      "The latest details no longer match your earlier answer, so you should reconfirm, ask for a different time, or slow it down.";
  } else if (response.status === "plan_confirmed") {
    title = "You confirmed this plan";
    summary =
      "Your confirmation is on file for the current version of the plan. If the details drift, you can still update your response.";
  } else if (response.status === "follow_up_after_plan") {
    title = "The scheduled time has passed";
    summary =
      "The response loop is done. The next truthful step is the private post-plan check-in, not another confirmation.";
  } else if (response.status === "conversation_closed") {
    title = "This conversation is closed";
    summary =
      "The plan-response loop is no longer active because the conversation is no longer live.";
  }

  if (response.status === "no_plan_response_needed") {
    return null;
  }

  return {
    state: response.status,
    label: formatStateLabel(response.status),
    title,
    summary,
    notes,
    plan,
    currentIntent: response.intent,
    canMarkViewed: response.status === "awaiting_my_plan_response",
    canRespond:
      !plan.isPast &&
      response.status !== "conversation_closed" &&
      response.status !== "follow_up_after_plan" &&
      response.status !== "awaiting_my_plan_response",
  };
}
