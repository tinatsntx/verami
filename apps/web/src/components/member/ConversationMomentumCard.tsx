import { Link } from 'react-router-dom';

import {
  conversationMomentumTone,
  type ConversationMomentumFlag,
  type ConversationMomentumModel,
  type ConversationMomentumQuickStart,
} from '../../lib/conversationMomentum';
import type { JourneyExperimentHint } from '../../lib/journeyExperiments';

type ConversationMomentumCardProps = {
  model: ConversationMomentumModel;
  className?: string;
  title?: string;
  onQuickStart?: (quickStart: ConversationMomentumQuickStart) => void;
  quickStartDisabled?: boolean;
  showPrimaryAction?: boolean;
  experimentHint?: JourneyExperimentHint | null;
};

function toneClasses(model: ConversationMomentumModel): string {
  const tone = conversationMomentumTone(model.state);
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

function flagClasses(flag: ConversationMomentumFlag): string {
  if (flag === 'plan_path_available') {
    return 'bg-emerald-100 text-emerald-700';
  }
  if (flag === 'safe_to_nudge') {
    return 'bg-amber-100 text-amber-800';
  }
  if (flag === 'your_turn_to_reply') {
    return 'bg-indigo-100 text-indigo-700';
  }
  if (flag === 'awaiting_other_person') {
    return 'bg-slate-200 text-slate-700';
  }
  return 'bg-slate-100 text-slate-700';
}

function flagLabel(flag: ConversationMomentumFlag): string {
  switch (flag) {
    case 'awaiting_other_person':
      return 'Waiting on them';
    case 'your_turn_to_reply':
      return 'Your turn';
    case 'concierge_help_recommended':
      return 'Concierge can help';
    case 'safe_to_nudge':
      return 'Safe to nudge';
    case 'plan_path_available':
      return 'Plan path available';
    default:
      return flag;
  }
}

export function ConversationMomentumCard({
  model,
  className = '',
  title = 'Conversation momentum',
  onQuickStart,
  quickStartDisabled = false,
  showPrimaryAction = true,
  experimentHint = null,
}: ConversationMomentumCardProps) {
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
            {model.flags.map((flag) => (
              <span
                key={flag}
                className={[
                  'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                  flagClasses(flag),
                ].join(' ')}
              >
                {flagLabel(flag)}
              </span>
            ))}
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

      {model.notes.length ? (
        <ul className="mt-3 space-y-1 text-xs text-slate-600">
          {model.notes.map((note) => (
            <li key={note}>{note}</li>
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
