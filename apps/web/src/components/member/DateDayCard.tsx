import type { DashboardPlanDayOfSignalKind } from "../../api/dashboard";
import type { DateDayModel } from "../../lib/dateDayJourney";

type DateDayBusyState = DashboardPlanDayOfSignalKind | "view" | null;

type DateDayCardProps = {
  model: DateDayModel;
  className?: string;
  title?: string;
  busyState?: DateDayBusyState;
  error?: string | null;
  onViewed?: () => Promise<void> | void;
  onSignal?: (kind: DashboardPlanDayOfSignalKind) => Promise<void> | void;
};

const SIGNAL_OPTIONS: Array<{
  kind: DashboardPlanDayOfSignalKind;
  label: string;
  description: string;
}> = [
  {
    kind: "still_on",
    label: "Still on",
    description: "Use this when the current plan still works for you today.",
  },
  {
    kind: "running_late",
    label: "Running late",
    description: "Signal that timing slipped, but the plan may still happen.",
  },
  {
    kind: "need_new_time",
    label: "Need a new time",
    description: "Use this when today no longer works and a clean reschedule is more honest.",
  },
  {
    kind: "help_me",
    label: "Need concierge help",
    description: "Use this when you need help navigating a same-day blocker.",
  },
  {
    kind: "report_no_show",
    label: "Possible no-show",
    description: "Use this only when the plan appears to have fallen through in real time.",
  },
];

function badgeClasses(state: DateDayModel["state"]): string {
  if (state === "all_set_for_plan") {
    return "bg-emerald-100 text-emerald-800";
  }
  if (
    state === "running_late_or_change_requested" ||
    state === "needs_day_of_help" ||
    state === "possible_no_show_help_available"
  ) {
    return "bg-amber-100 text-amber-900";
  }
  if (state === "conversation_closed") {
    return "bg-rose-100 text-rose-700";
  }
  if (state === "post_plan_reflection_ready") {
    return "bg-cyan-100 text-cyan-800";
  }
  return "bg-slate-100 text-slate-700";
}

export function DateDayCard({
  model,
  className = "",
  title = "Date-day loop",
  busyState = null,
  error = null,
  onViewed,
  onSignal,
}: DateDayCardProps) {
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
            Mark the date-day check-in as reviewed before you choose the signal that best matches
            what is true right now.
          </p>
          <button
            type="button"
            onClick={() => void onViewed()}
            disabled={busyState === "view"}
            className="mt-3 rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busyState === "view" ? "Saving…" : "I reviewed the date-day check-in"}
          </button>
        </div>
      ) : null}

      {model.canSignal && onSignal ? (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Save a same-day signal
          </p>
          <div className="grid gap-2">
            {SIGNAL_OPTIONS.map((option) => {
              const selected = model.currentSignal === option.kind;
              const busy = busyState === option.kind;
              return (
                <button
                  key={option.kind}
                  type="button"
                  onClick={() => void onSignal(option.kind)}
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
