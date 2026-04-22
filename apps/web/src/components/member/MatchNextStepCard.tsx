import { Link } from "react-router-dom";

import type { MatchJourneyFlag, MatchJourneyModel, MatchJourneyQuickStart } from "../../lib/matchJourney";

type MatchNextStepCardProps = {
  model: MatchJourneyModel;
  className?: string;
  title?: string;
  onQuickStart?: (quickStart: MatchJourneyQuickStart) => void;
  quickStartDisabled?: boolean;
  showPrimaryAction?: boolean;
};

function planningStateClasses(model: MatchJourneyModel): string {
  if (model.planningState === "stake_confirmed") {
    return "bg-emerald-100 text-emerald-800";
  }
  if (model.planningState === "stake_pending") {
    return "bg-amber-100 text-amber-800";
  }
  if (model.planningState === "conversation_cooled" || model.planningState === "conversation_closed") {
    return "bg-rose-100 text-rose-700";
  }
  return "bg-indigo-100 text-indigo-700";
}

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

export function MatchNextStepCard({
  model,
  className = "",
  title = "My next step",
  onQuickStart,
  quickStartDisabled = false,
  showPrimaryAction = true,
}: MatchNextStepCardProps) {
  const quickStarts = onQuickStart ? model.planningQuickStarts.slice(0, 3) : [];

  return (
    <article
      className={[
        "rounded-2xl border border-slate-200 bg-white p-4",
        className,
      ]
        .join(" ")
        .trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">{title}</h3>
          <div className="flex flex-wrap items-center gap-2">
            <span className={["rounded-full px-2 py-0.5 text-[11px] font-semibold", planningStateClasses(model)].join(" ")}>
              {model.planningLabel}
            </span>
            {model.planningAssistRecommended ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                Concierge can help
              </span>
            ) : null}
            {model.flags.map((flag) => (
              <span
                key={flag}
                className={["rounded-full px-2 py-0.5 text-[11px] font-semibold", flagClasses(flag)].join(" ")}
              >
                {flagLabel(flag)}
              </span>
            ))}
          </div>
        </div>
        {showPrimaryAction && model.nextAction?.href ? (
          <Link
            to={model.nextAction.href}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            {model.nextAction.label}
          </Link>
        ) : null}
      </div>

      <div className="mt-3 space-y-1">
        <p className="text-sm font-semibold text-slate-900">{model.planningTitle}</p>
        <p className="text-sm text-slate-600">{model.planningSummary}</p>
      </div>

      {quickStarts.length ? (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Ask concierge to</p>
          <div className="flex flex-wrap gap-2">
            {quickStarts.map((quickStart) => (
              <button
                key={quickStart.key}
                type="button"
                onClick={() => onQuickStart?.(quickStart)}
                disabled={quickStartDisabled}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {quickStart.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </article>
  );
}
