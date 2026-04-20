import type { DashboardNextStepIntent } from '../../api/dashboard';
import type { NextStepAlignmentModel } from '../../lib/nextStepAlignment';

type NextStepBusyState = DashboardNextStepIntent | 'view' | null;

type NextStepCardProps = {
  model: NextStepAlignmentModel;
  className?: string;
  title?: string;
  busyState?: NextStepBusyState;
  error?: string | null;
  reportBlockHref?: string | null;
  onViewed?: () => Promise<void> | void;
  onRespond?: (intent: DashboardNextStepIntent) => Promise<void> | void;
};

const NEXT_STEP_OPTIONS: Array<{
  intent: DashboardNextStepIntent;
  label: string;
  description: string;
}> = [
  {
    intent: 'help_me_plan_second_date',
    label: 'Help me plan a second date',
    description: 'Save that you want low-pressure help shaping a second-date proposal.',
  },
  {
    intent: 'i_want_more_chat_first',
    label: 'I want more chat first',
    description: 'Save that you want to keep this lighter before anyone pushes the next plan.',
  },
  {
    intent: 'not_ready_yet',
    label: 'Not ready yet',
    description: 'Save that you want more time or a softer pause before deciding the next step.',
  },
  {
    intent: 'help_me_close_kindly',
    label: 'Help me close kindly',
    description: 'Save that you want a respectful close instead of more momentum.',
  },
  {
    intent: 'i_need_concierge_help',
    label: 'I need concierge help',
    description: 'Use this when the next move feels unclear, fragile, or support-heavy.',
  },
];

function badgeClasses(state: NextStepAlignmentModel['state']): string {
  if (state === 'ready_for_second_date_proposal' || state === 'second_date_possible') {
    return 'bg-emerald-100 text-emerald-800';
  }
  if (state === 'graceful_close_recommended') {
    return 'bg-amber-100 text-amber-900';
  }
  if (state === 'keep_it_light_for_now' || state === 'waiting_on_more_time') {
    return 'bg-cyan-100 text-cyan-800';
  }
  if (state === 'concierge_follow_up_available') {
    return 'bg-indigo-100 text-indigo-700';
  }
  if (state === 'safety_follow_up_active' || state === 'conversation_closed') {
    return 'bg-rose-100 text-rose-700';
  }
  return 'bg-slate-100 text-slate-700';
}

export function NextStepCard({
  model,
  className = '',
  title = 'Next-step guidance',
  busyState = null,
  error = null,
  reportBlockHref = null,
  onViewed,
  onRespond,
}: NextStepCardProps) {
  return (
    <article
      className={['rounded-2xl border border-slate-200 bg-white p-4', className].join(' ').trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            {title}
          </p>
          <span
            className={[
              'inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold',
              badgeClasses(model.state),
            ].join(' ')}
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

      <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        {model.privateNote}
      </p>

      {model.showSafetyReminder ? (
        <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          <p>
            If anything felt off or unsafe, you do not need to keep engaging just to create closure.
          </p>
          {reportBlockHref ? (
            <a
              href={reportBlockHref}
              className="mt-2 inline-flex rounded-md border border-rose-300 px-2.5 py-1 font-semibold text-rose-700"
            >
              Open safety tools
            </a>
          ) : null}
        </div>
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

      {model.canMarkViewed && onViewed ? (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
          <p className="text-xs text-slate-600">
            Mark this private next-step loop as reviewed before you save what you want next. That
            keeps the decision tied to the current post-date state, not an older version.
          </p>
          <button
            type="button"
            onClick={() => void onViewed()}
            disabled={busyState === 'view'}
            className="mt-3 rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busyState === 'view' ? 'Saving…' : 'I reviewed the next-step loop'}
          </button>
        </div>
      ) : null}

      {model.canRespond && onRespond ? (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Save your private next step
          </p>
          <div className="grid gap-2">
            {NEXT_STEP_OPTIONS.map((option) => {
              const selected = model.currentIntent === option.intent;
              const busy = busyState === option.intent;
              return (
                <button
                  key={option.intent}
                  type="button"
                  onClick={() => void onRespond(option.intent)}
                  disabled={busyState !== null}
                  className={[
                    'rounded-xl border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-60',
                    selected
                      ? 'border-[var(--verami-color-primary)] bg-[color:rgba(79,70,229,0.08)]'
                      : 'border-slate-200 bg-slate-50 hover:border-slate-300',
                  ].join(' ')}
                >
                  <p className="text-sm font-semibold text-slate-900">
                    {busy ? 'Saving…' : option.label}
                  </p>
                  <p className="mt-1 text-xs text-slate-600">{option.description}</p>
                </button>
              );
            })}
          </div>
        </div>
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

      {error ? (
        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </p>
      ) : null}
    </article>
  );
}
