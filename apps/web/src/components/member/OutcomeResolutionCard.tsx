import type { DashboardOutcomeResolutionIntent } from "../../api/dashboard";
import type { OutcomeResolutionModel } from "../../lib/outcomeResolution";

type OutcomeResolutionBusyState = DashboardOutcomeResolutionIntent | "view" | null;

type OutcomeResolutionCardProps = {
  model: OutcomeResolutionModel;
  className?: string;
  title?: string;
  busyState?: OutcomeResolutionBusyState;
  error?: string | null;
  onViewed?: () => Promise<void> | void;
  onRespond?: (intent: DashboardOutcomeResolutionIntent) => Promise<void> | void;
};

const OUTCOME_OPTIONS: Array<{
  intent: DashboardOutcomeResolutionIntent;
  label: string;
  description: string;
}> = [
  {
    intent: "happened_and_interested",
    label: "It happened, open to another date",
    description: "Save that the date happened and you are open to a second date.",
  },
  {
    intent: "happened_not_sure",
    label: "It happened, not sure yet",
    description: "Save that the date happened, but you are not ready to decide the next step.",
  },
  {
    intent: "happened_not_continuing",
    label: "It happened, not continuing",
    description: "Save that the date happened, but you do not want another date.",
  },
  {
    intent: "did_not_happen_need_recovery",
    label: "It did not happen, need recovery",
    description: "Use this when the plan fell through and you want recovery help.",
  },
  {
    intent: "did_not_happen_not_continuing",
    label: "It did not happen, not continuing",
    description: "Use this when the plan did not happen and you want to close it out.",
  },
  {
    intent: "need_concierge_help",
    label: "Need concierge help",
    description: "Use this if you want help deciding the cleanest next step.",
  },
  {
    intent: "felt_unsafe",
    label: "I felt unsafe",
    description: "Use this when the experience raised a safety concern and you want support-first follow-up.",
  },
];

function badgeClasses(state: OutcomeResolutionModel["state"]): string {
  if (state === "interested_in_second_date") {
    return "bg-emerald-100 text-emerald-800";
  }
  if (state === "graceful_close" || state === "plan_did_not_happen") {
    return "bg-amber-100 text-amber-900";
  }
  if (state === "needs_recovery" || state === "not_sure_yet") {
    return "bg-cyan-100 text-cyan-800";
  }
  if (state === "safety_follow_up" || state === "conversation_closed") {
    return "bg-rose-100 text-rose-700";
  }
  return "bg-slate-100 text-slate-700";
}

export function OutcomeResolutionCard({
  model,
  className = "",
  title = "Outcome resolution",
  busyState = null,
  error = null,
  onViewed,
  onRespond,
}: OutcomeResolutionCardProps) {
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

      <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        {model.privateNote}
      </p>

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
            Mark the private outcome loop as reviewed before you save what happened. That keeps the
            answer tied to the current plan version, not an older one.
          </p>
          <button
            type="button"
            onClick={() => void onViewed()}
            disabled={busyState === "view"}
            className="mt-3 rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busyState === "view" ? "Saving…" : "I reviewed the private outcome loop"}
          </button>
        </div>
      ) : null}

      {model.canRespond && onRespond ? (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Save your private outcome
          </p>
          <div className="grid gap-2">
            {OUTCOME_OPTIONS.map((option) => {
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
