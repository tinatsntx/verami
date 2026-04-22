import { Link } from 'react-router-dom';

import type { MatchOutcomeModel } from '../../lib/planJourney';
import type { MatchJourneyQuickStart } from '../../lib/matchJourney';

type MatchOutcomeCardProps = {
  model: MatchOutcomeModel;
  className?: string;
  title?: string;
  onQuickStart?: (quickStart: MatchJourneyQuickStart) => void;
  quickStartDisabled?: boolean;
  showPrimaryAction?: boolean;
};

function reliabilityClasses(status: MatchOutcomeModel['reliabilityStatus']): string {
  switch (status) {
    case 'completed_check_in':
      return 'bg-emerald-100 text-emerald-800';
    case 'follow_up_recommended':
      return 'bg-indigo-100 text-indigo-700';
    case 'cooled_after_plan':
      return 'bg-amber-100 text-amber-800';
    case 'safety_follow_up':
      return 'bg-rose-100 text-rose-700';
    default:
      return 'bg-slate-200 text-slate-700';
  }
}

export function MatchOutcomeCard({
  model,
  className = '',
  title = 'What we learned',
  onQuickStart,
  quickStartDisabled = false,
  showPrimaryAction = true,
}: MatchOutcomeCardProps) {
  const quickStarts = onQuickStart ? model.quickStarts.slice(0, 2) : [];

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
            <span className="rounded-full bg-cyan-100 px-2 py-0.5 text-[11px] font-semibold text-cyan-800">
              {model.label}
            </span>
            <span
              className={[
                'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                reliabilityClasses(model.reliabilityStatus),
              ].join(' ')}
            >
              {model.reliabilityLabel}
            </span>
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
      </div>

      {model.notes.length ? (
        <ul className="mt-3 space-y-1 text-xs text-slate-600">
          {model.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Private signal summary
        </p>
        <p className="mt-1 text-sm text-slate-700">{model.reliabilitySummary}</p>
        {model.reliabilityNotes.length ? (
          <ul className="mt-2 space-y-1 text-xs text-slate-600">
            {model.reliabilityNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        ) : null}
      </div>

      {model.privateNotes ? (
        <div className="mt-3 rounded-xl border border-slate-200 bg-white px-3 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Your private note
          </p>
          <p className="mt-1 text-sm text-slate-700">{model.privateNotes}</p>
        </div>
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

      <div className="mt-3 rounded-xl border border-rose-100 bg-rose-50 px-3 py-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-rose-700">
          Safety continuity
        </p>
        <p className="mt-1 text-sm text-rose-900">{model.safetyNote}</p>
      </div>

      <p className="mt-3 text-xs text-slate-500">{model.visibilityNote}</p>
    </article>
  );
}
