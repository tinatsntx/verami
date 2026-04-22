import type { DashboardPlanResponseIntent } from "../../api/dashboard";
import type { PlanResponseModel } from "../../lib/planResponse";

type PlanResponseBusyState = DashboardPlanResponseIntent | "view" | null;

type PlanResponseCardProps = {
  model: PlanResponseModel;
  className?: string;
  title?: string;
  busyState?: PlanResponseBusyState;
  error?: string | null;
  onViewed?: () => Promise<void> | void;
  onRespond?: (intent: DashboardPlanResponseIntent) => Promise<void> | void;
};

const RESPONSE_OPTIONS: Array<{
  intent: DashboardPlanResponseIntent;
  label: string;
  description: string;
}> = [
  {
    intent: "confirm_interest",
    label: "I’m in",
    description: "Use this when the current plan still works for you.",
  },
  {
    intent: "need_different_time",
    label: "Need a different time",
    description: "Keep the plan alive, but move it to an easier slot.",
  },
  {
    intent: "need_more_chat_first",
    label: "Need more chat first",
    description: "You are still interested, but not ready to lock the plan yet.",
  },
  {
    intent: "ask_concierge_for_help",
    label: "Ask concierge for help",
    description: "Use this if you want help clarifying the next step.",
  },
  {
    intent: "not_interested_in_this_plan",
    label: "Not this plan",
    description: "This saves that the current plan does not work for you.",
  },
];

function badgeClasses(state: PlanResponseModel["state"]): string {
  if (state === "plan_confirmed") {
    return "bg-emerald-100 text-emerald-800";
  }
  if (state === "needs_new_time" || state === "not_ready_to_confirm") {
    return "bg-amber-100 text-amber-900";
  }
  if (state === "conversation_closed") {
    return "bg-rose-100 text-rose-700";
  }
  if (state === "follow_up_after_plan") {
    return "bg-cyan-100 text-cyan-800";
  }
  return "bg-slate-100 text-slate-700";
}

export function PlanResponseCard({
  model,
  className = "",
  title = "Plan response",
  busyState = null,
  error = null,
  onViewed,
  onRespond,
}: PlanResponseCardProps) {
  return (
    <article
      className={["rounded-2xl border border-slate-200 bg-white p-4", className].join(" ").trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            {title}
          </p>
          <span
            className={[
              "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
              badgeClasses(model.state),
            ].join(" ")}
          >
            {model.label}
          </span>
        </div>
      </div>

      <div className="mt-3 space-y-1">
        <p className="text-sm font-semibold text-slate-900">{model.title}</p>
        <p className="text-sm text-slate-600">{model.summary}</p>
      </div>

      {model.notes.length ? (
        <ul className="mt-3 space-y-1 text-xs text-slate-600">
          {model.notes.map((note) => (
            <li key={note} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              {note}
            </li>
          ))}
        </ul>
      ) : null}

      {model.canMarkViewed && onViewed ? (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
          <p className="text-xs text-slate-600">
            Mark the latest plan as reviewed before you answer. That keeps the response loop tied to
            the current version instead of an older plan.
          </p>
          <button
            type="button"
            onClick={() => void onViewed()}
            disabled={busyState === "view"}
            className="mt-3 rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busyState === "view" ? "Saving…" : "I reviewed the latest plan"}
          </button>
        </div>
      ) : null}

      {model.canRespond && onRespond ? (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Save your response
          </p>
          <div className="grid gap-2">
            {RESPONSE_OPTIONS.map((option) => {
              const selected = model.currentIntent === option.intent;
              const busy = busyState === option.intent;
              return (
                <button
                  key={option.intent}
                  type="button"
                  onClick={() => void onRespond(option.intent)}
                  disabled={busyState !== null}
                  className={[
                    "rounded-xl border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-60",
                    selected
                      ? "border-[var(--verami-color-primary)] bg-[color:rgba(79,70,229,0.08)]"
                      : "border-slate-200 bg-slate-50 hover:border-slate-300",
                  ].join(" ")}
                >
                  <p className="text-sm font-semibold text-slate-900">
                    {busy ? "Saving…" : option.label}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">{option.description}</p>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </p>
      ) : null}
    </article>
  );
}
