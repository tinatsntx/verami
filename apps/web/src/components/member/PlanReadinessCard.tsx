import { Link } from 'react-router-dom';

import { planReadinessTone, type PlanReadinessModel } from '../../lib/planReadiness';
import type { JourneyExperimentHint } from '../../lib/journeyExperiments';
import type { MatchJourneyQuickStart } from '../../lib/matchJourney';

type PlanReadinessCardProps = {
  model: PlanReadinessModel;
  className?: string;
  title?: string;
  onQuickStart?: (quickStart: MatchJourneyQuickStart) => void;
  quickStartDisabled?: boolean;
  showPrimaryAction?: boolean;
  experimentHint?: JourneyExperimentHint | null;
};

function toneClasses(model: PlanReadinessModel): string {
  const tone = planReadinessTone(model.state);
  if (tone === 'emerald') {
    return 'bg-emerald-100 text-emerald-800';
  }
  if (tone === 'amber') {
    return 'bg-amber-100 text-amber-800';
  }
  if (tone === 'rose') {
    return 'bg-rose-100 text-rose-700';
  }
  if (tone === 'slate') {
    return 'bg-slate-200 text-slate-700';
  }
  return 'bg-indigo-100 text-indigo-700';
}

export function PlanReadinessCard({
  model,
  className = '',
  title = 'Plan readiness',
  onQuickStart,
  quickStartDisabled = false,
  showPrimaryAction = true,
  experimentHint = null,
}: PlanReadinessCardProps) {
  const quickStarts = onQuickStart ? model.quickStarts.slice(0, 3) : [];

  return (
    <article
      className={['rounded-2xl border border-slate-200 bg-white p-4', className].join(' ').trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            {title}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={[
                'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                toneClasses(model),
              ].join(' ')}
            >
              {model.label}
            </span>
            {model.conciergeHelpRecommended ? (
              <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                Concierge can help
              </span>
            ) : null}
            {model.safetyToolsEmphasized ? (
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                Keep safety tools visible
              </span>
            ) : null}
            {experimentHint ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                {experimentHint.badge}
              </span>
            ) : null}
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
        <p className="text-sm font-semibold text-slate-900">{model.title}</p>
        <p className="text-sm text-slate-600">{model.summary}</p>
        {experimentHint ? <p className="text-xs text-slate-500">{experimentHint.note}</p> : null}
      </div>

      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          Why this suggestion
        </p>
        <p className="mt-1 text-sm text-slate-600">{model.whyThisSuggestion}</p>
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

      {quickStarts.length ? (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Ask concierge to
          </p>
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
