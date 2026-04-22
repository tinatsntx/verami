import type { OutcomeAlignmentModel } from "../../lib/outcomeAlignment";

type OutcomeAlignmentCardProps = {
  model: OutcomeAlignmentModel;
  className?: string;
  title?: string;
};

function badgeClasses(state: OutcomeAlignmentModel["state"]): string {
  if (state === "mutual_second_date_ready") {
    return "bg-emerald-100 text-emerald-800";
  }
  if (state === "graceful_close_ready" || state === "one_sided_interest") {
    return "bg-amber-100 text-amber-900";
  }
  if (state === "mutual_not_sure" || state === "awaiting_other_outcome") {
    return "bg-cyan-100 text-cyan-800";
  }
  if (state === "needs_concierge_follow_up") {
    return "bg-indigo-100 text-indigo-700";
  }
  if (state === "safety_follow_up" || state === "conversation_closed") {
    return "bg-rose-100 text-rose-700";
  }
  return "bg-slate-100 text-slate-700";
}

export function OutcomeAlignmentCard({
  model,
  className = "",
  title = "Mutual next-step guidance",
}: OutcomeAlignmentCardProps) {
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
        {model.recommendedAction}
      </p>

      {model.showSafetyReminder ? (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          If anything felt off or unsafe, you do not need to keep engaging. Use concierge or support
          before you decide on any next move.
        </p>
      ) : null}

      {model.notes.length ? (
        <ul className="mt-3 space-y-1 text-xs text-slate-600">
          {model.notes.map((note) => (
            <li key={note} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              {note}
            </li>
          ))}
        </ul>
      ) : null}

      {model.primaryAction || model.secondaryActions.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {model.primaryAction ? (
            <a
              href={model.primaryAction.href}
              className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white"
            >
              {model.primaryAction.label}
            </a>
          ) : null}
          {model.secondaryActions.map((action) => (
            <a
              key={`${action.label}-${action.href}`}
              href={action.href}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              {action.label}
            </a>
          ))}
        </div>
      ) : null}
    </article>
  );
}
