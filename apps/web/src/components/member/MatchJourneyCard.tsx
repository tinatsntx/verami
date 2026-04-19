import { Link } from "react-router-dom";

import type { MatchJourneyFlag, MatchJourneyModel } from "../../lib/matchJourney";

type MatchJourneyCardProps = {
  model: MatchJourneyModel;
  className?: string;
  compact?: boolean;
};

function flagClasses(flag: MatchJourneyFlag): string {
  if (flag === "stake_available") {
    return "bg-emerald-100 text-emerald-700";
  }
  if (flag === "verification_required") {
    return "bg-amber-100 text-amber-800";
  }
  return "bg-slate-200 text-slate-700";
}

function flagLabel(flag: MatchJourneyFlag): string {
  if (flag === "stake_available") {
    return "Date Stakes available";
  }
  if (flag === "verification_required") {
    return "Verification blocker";
  }
  return "Membership blocker";
}

export function MatchJourneyCard({ model, className = "", compact = false }: MatchJourneyCardProps) {
  return (
    <article
      className={[
        "rounded-2xl border border-slate-200 bg-slate-50 p-4",
        className,
      ]
        .join(" ")
        .trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-indigo-700">
              {model.primaryLabel}
            </span>
            {model.flags.map((flag) => (
              <span
                key={flag}
                className={["rounded-full px-2 py-0.5 text-[11px] font-semibold", flagClasses(flag)].join(" ")}
              >
                {flagLabel(flag)}
              </span>
            ))}
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">{model.title}</p>
            <p className="mt-1 text-sm text-slate-600">{model.summary}</p>
          </div>
        </div>
        {model.nextAction?.href ? (
          <Link
            to={model.nextAction.href}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            {model.nextAction.label}
          </Link>
        ) : null}
      </div>

      {model.notes.length && !compact ? (
        <ul className="mt-3 space-y-1 text-xs text-slate-600">
          {model.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}

      {model.nextAction?.detail ? (
        <div className="mt-3 rounded-xl border border-white/70 bg-white px-3 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Best next move</p>
          <p className="mt-1 text-sm text-slate-700">{model.nextAction.detail}</p>
        </div>
      ) : !model.nextAction ? (
        <div className="mt-3 rounded-xl border border-white/70 bg-white px-3 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Best next move</p>
          <p className="mt-1 text-sm text-slate-700">Use the live controls already on this screen so the next step stays truthful.</p>
        </div>
      ) : null}
    </article>
  );
}
