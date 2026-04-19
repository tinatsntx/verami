import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import type { MatchPlanModel } from '../../lib/planJourney';
import type { MatchJourneyQuickStart } from '../../lib/matchJourney';

type MatchPlanCardProps = {
  model: MatchPlanModel;
  className?: string;
  onQuickStart?: (quickStart: MatchJourneyQuickStart) => void;
  quickStartDisabled?: boolean;
  onConfirmPlan?: (payload: {
    activity: string;
    venue: string;
    startsAt: string;
  }) => Promise<void> | void;
  confirmBusy?: boolean;
  confirmError?: string | null;
  onSubmitFeedback?: (payload: {
    followUpInterest: 'yes' | 'maybe' | 'no';
    connection: number;
    logistics: number;
    feltSafe: number;
    notes?: string | null;
  }) => Promise<void> | void;
  feedbackBusy?: boolean;
  feedbackError?: string | null;
};

function formatPlanTime(value: string | null): string | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function toDateTimeLocalValue(value: string | null): string {
  if (!value) {
    return '';
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }
  const local = new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function toIsoFromLocal(value: string): string {
  return new Date(value).toISOString();
}

function badgeClasses(state: MatchPlanModel['state']): string {
  if (state === 'feedback_submitted') {
    return 'bg-emerald-100 text-emerald-800';
  }
  if (state === 'follow_up_after_plan') {
    return 'bg-amber-100 text-amber-800';
  }
  if (state === 'stake_pending' || state === 'stake_confirmed') {
    return 'bg-indigo-100 text-indigo-800';
  }
  if (state === 'plan_confirmed' || state === 'ready_to_confirm_plan') {
    return 'bg-cyan-100 text-cyan-800';
  }
  if (state === 'conversation_closed') {
    return 'bg-rose-100 text-rose-700';
  }
  return 'bg-slate-100 text-slate-700';
}

const SCORE_OPTIONS = [1, 2, 3, 4, 5] as const;

export function MatchPlanCard({
  model,
  className = '',
  onQuickStart,
  quickStartDisabled = false,
  onConfirmPlan,
  confirmBusy = false,
  confirmError = null,
  onSubmitFeedback,
  feedbackBusy = false,
  feedbackError = null,
}: MatchPlanCardProps) {
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [activity, setActivity] = useState(model.plan?.activity ?? 'Coffee');
  const [venue, setVenue] = useState(model.plan?.venue ?? '');
  const [startsAt, setStartsAt] = useState(toDateTimeLocalValue(model.plan?.startsAt ?? null));
  const [followUpInterest, setFollowUpInterest] = useState<'yes' | 'maybe' | 'no'>('maybe');
  const [connection, setConnection] = useState('4');
  const [logistics, setLogistics] = useState('4');
  const [feltSafe, setFeltSafe] = useState('5');
  const [notes, setNotes] = useState('');
  const formattedPlanTime = useMemo(
    () => formatPlanTime(model.plan?.startsAt ?? null),
    [model.plan?.startsAt],
  );

  const handleConfirmPlan = async () => {
    if (!onConfirmPlan || !activity.trim() || !venue.trim() || !startsAt) {
      return;
    }
    await onConfirmPlan({
      activity: activity.trim(),
      venue: venue.trim(),
      startsAt: toIsoFromLocal(startsAt),
    });
    setShowPlanForm(false);
  };

  const handleSubmitFeedback = async () => {
    if (!onSubmitFeedback) {
      return;
    }
    await onSubmitFeedback({
      followUpInterest,
      connection: Number.parseInt(connection, 10),
      logistics: Number.parseInt(logistics, 10),
      feltSafe: Number.parseInt(feltSafe, 10),
      notes: notes.trim().length ? notes.trim() : null,
    });
  };

  return (
    <article
      className={['rounded-2xl border border-slate-200 bg-white p-4', className].join(' ').trim()}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Plan loop
          </h3>
          <span
            className={[
              'rounded-full px-2 py-0.5 text-[11px] font-semibold',
              badgeClasses(model.state),
            ].join(' ')}
          >
            {model.label}
          </span>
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

      <div className="mt-3 space-y-1">
        <p className="text-sm font-semibold text-slate-900">{model.title}</p>
        <p className="text-sm text-slate-600">{model.summary}</p>
      </div>

      {model.plan ? (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
            Current plan
          </p>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {model.plan.activity ?? 'Simple plan'}
          </p>
          <p className="text-sm text-slate-600">
            {[model.plan.venue, formattedPlanTime].filter(Boolean).join(' • ') ||
              'Time and venue still need clarity.'}
          </p>
          {model.plan.currentUserFeedback?.followUpInterest ? (
            <p className="mt-2 text-xs text-slate-500">
              Your check-in:{' '}
              {model.plan.currentUserFeedback.followUpInterest === 'yes'
                ? 'open to another date'
                : model.plan.currentUserFeedback.followUpInterest === 'maybe'
                  ? 'unsure yet'
                  : 'not a fit'}
              .
            </p>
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

      {model.quickStarts.length && onQuickStart ? (
        <div className="mt-3 space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Ask concierge to
          </p>
          <div className="flex flex-wrap gap-2">
            {model.quickStarts.map((quickStart) => (
              <button
                key={quickStart.key}
                type="button"
                onClick={() => onQuickStart(quickStart)}
                disabled={quickStartDisabled}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {quickStart.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {model.canConfirmPlan && onConfirmPlan ? (
        <div className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900">Confirm a simple plan</p>
            <button
              type="button"
              onClick={() => setShowPlanForm((current) => !current)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
            >
              {showPlanForm ? 'Hide form' : 'Open form'}
            </button>
          </div>
          <p className="text-xs text-slate-600">
            This records one concrete next step. It is not a booking engine and it does not replace
            confirming details in chat.
          </p>
          {showPlanForm ? (
            <div className="grid gap-3 md:grid-cols-2">
              <label className="space-y-1 text-xs font-semibold text-slate-600 md:col-span-2">
                Activity
                <input
                  value={activity}
                  onChange={(event) => setActivity(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                  placeholder="Coffee, walk, drinks, museum"
                />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-600">
                Venue or area
                <input
                  value={venue}
                  onChange={(event) => setVenue(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                  placeholder="Bishop Arts, Uptown, Katy Trail"
                />
              </label>
              <label className="space-y-1 text-xs font-semibold text-slate-600">
                Time
                <input
                  type="datetime-local"
                  value={startsAt}
                  onChange={(event) => setStartsAt(event.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                />
              </label>
              {confirmError ? (
                <p className="text-xs text-rose-600 md:col-span-2">{confirmError}</p>
              ) : null}
              <div className="md:col-span-2">
                <button
                  type="button"
                  onClick={() => void handleConfirmPlan()}
                  disabled={confirmBusy || !activity.trim() || !venue.trim() || !startsAt}
                  className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {confirmBusy ? 'Saving plan…' : 'Save confirmed plan'}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {model.canSubmitFeedback && onSubmitFeedback ? (
        <div className="mt-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
          <div>
            <p className="text-sm font-semibold text-slate-900">Post-plan check-in</p>
            <p className="text-xs text-slate-600">
              This is your own check-in on connection, logistics, and safety. It does not auto-label
              the other person.
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              Interested in another date?
              <select
                value={followUpInterest}
                onChange={(event) =>
                  setFollowUpInterest(event.target.value as 'yes' | 'maybe' | 'no')
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
              >
                <option value="yes">Yes</option>
                <option value="maybe">Maybe</option>
                <option value="no">No</option>
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              Connection
              <select
                value={connection}
                onChange={(event) => setConnection(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
              >
                {SCORE_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              Logistics
              <select
                value={logistics}
                onChange={(event) => setLogistics(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
              >
                {SCORE_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600">
              Felt safe
              <select
                value={feltSafe}
                onChange={(event) => setFeltSafe(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
              >
                {SCORE_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-600 md:col-span-2">
              Notes
              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                className="min-h-[88px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal text-slate-900"
                placeholder="Optional: what felt clear, confusing, or worth remembering?"
              />
            </label>
            {feedbackError ? (
              <p className="text-xs text-rose-600 md:col-span-2">{feedbackError}</p>
            ) : null}
            <div className="md:col-span-2">
              <button
                type="button"
                onClick={() => void handleSubmitFeedback()}
                disabled={feedbackBusy}
                className="rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {feedbackBusy ? 'Saving check-in…' : 'Submit check-in'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <p className="mt-3 text-xs text-slate-500">
        Premium safety note: keep first plans public, keep updates explicit in chat, and use report
        or manual block tools if the plan changes in a way that feels coercive or off.
      </p>
    </article>
  );
}
