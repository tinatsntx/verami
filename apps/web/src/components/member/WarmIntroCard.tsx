import { useEffect, useRef } from 'react';

import type {
  DashboardWarmIntroPacket,
  DashboardWarmIntroResponseIntent,
} from '../../api/dashboard';
import { buildWarmIntroResponseModel } from '../../lib/warmIntro';
import type { JourneyExperimentHint } from '../../lib/journeyExperiments';

type WarmIntroCardProps = {
  packet: DashboardWarmIntroPacket;
  className?: string;
  title?: string;
  preview?: boolean;
  partnerName?: string | null;
  onViewed?: () => void | Promise<void>;
  onRespond?: (intent: DashboardWarmIntroResponseIntent) => void | Promise<void>;
  respondingIntent?: DashboardWarmIntroResponseIntent | null;
  reportBlockHref?: string | null;
  experimentHint?: JourneyExperimentHint | null;
};

function formatUpdatedAt(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function responseToneClasses(tone: ReturnType<typeof buildWarmIntroResponseModel>['tone']): string {
  if (tone === 'positive') {
    return 'bg-emerald-100 text-emerald-800';
  }
  if (tone === 'warning') {
    return 'bg-amber-100 text-amber-900';
  }
  if (tone === 'muted') {
    return 'bg-slate-200 text-slate-700';
  }
  return 'bg-indigo-100 text-indigo-700';
}

export function WarmIntroCard({
  packet,
  className = '',
  title = 'Warm intro',
  preview = false,
  partnerName = null,
  onViewed,
  onRespond,
  respondingIntent = null,
  reportBlockHref = null,
  experimentHint = null,
}: WarmIntroCardProps) {
  const viewedPacketIdRef = useRef<string | null>(null);
  const updatedAtLabel = formatUpdatedAt(packet.updatedAt);
  const whyBullets = packet.whyThisCouldWork.filter(Boolean).slice(0, 3);
  const responseModel = buildWarmIntroResponseModel(packet, { partnerName });

  useEffect(() => {
    if (!packet.id || !onViewed) {
      return;
    }
    if (viewedPacketIdRef.current === packet.id) {
      return;
    }
    viewedPacketIdRef.current = packet.id;
    void onViewed();
  }, [onViewed, packet.id]);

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
            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
              Curated guidance
            </span>
            {!preview ? (
              <span
                className={[
                  'rounded-full px-2 py-0.5 text-[11px] font-semibold',
                  responseToneClasses(responseModel.tone),
                ].join(' ')}
              >
                {responseModel.badgeLabel}
              </span>
            ) : null}
            {preview ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                Member preview
              </span>
            ) : null}
            {experimentHint ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                {experimentHint.badge}
              </span>
            ) : null}
          </div>
        </div>
        {updatedAtLabel ? (
          <span className="text-xs text-slate-500">Updated {updatedAtLabel}</span>
        ) : null}
      </div>

      <div className="mt-3 space-y-1">
        <p className="text-sm font-semibold text-slate-900">{packet.headline}</p>
        <p className="text-xs text-slate-500">
          Treat this as a conversation starter, not a deterministic prediction.
        </p>
        {experimentHint ? (
          <p className="text-xs text-slate-500">{experimentHint.note}</p>
        ) : null}
        {!preview ? <p className="text-sm text-slate-700">{responseModel.summary}</p> : null}
        {!preview && responseModel.responseLabel ? (
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
            Saved response: {responseModel.responseLabel}
          </p>
        ) : null}
      </div>

      {whyBullets.length ? (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Why this could work
          </p>
          <ul className="mt-2 space-y-1 text-sm text-slate-700">
            {whyBullets.map((bullet) => (
              <li key={bullet}>{bullet}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            A good first topic
          </p>
          <p className="mt-1 text-sm text-slate-700">{packet.conversationStarter}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            What to do next
          </p>
          <p className="mt-1 text-sm text-slate-700">{packet.goodNextStep}</p>
        </div>
      </div>

      {packet.safetyNote ? (
        <div className="mt-3 rounded-xl border border-rose-100 bg-rose-50 px-3 py-2">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-rose-700">
            Safety note
          </p>
          <p className="mt-1 text-sm text-rose-900">{packet.safetyNote}</p>
        </div>
      ) : null}

      {!preview && responseModel.canRespond && onRespond ? (
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['interested', 'Interested'],
                ['need_help', 'Help me open'],
                ['not_now', 'Not now'],
                ['pass', 'Pass'],
              ] as const
            ).map(([intent, label]) => (
              <button
                key={intent}
                type="button"
                onClick={() => void onRespond(intent)}
                disabled={respondingIntent !== null}
                className={[
                  'rounded-md border px-3 py-1.5 text-xs font-semibold transition',
                  respondingIntent === intent
                    ? 'border-[var(--verami-color-primary)] bg-[color:rgba(20,184,166,0.08)] text-[var(--verami-color-primary)]'
                    : 'border-slate-300 bg-white text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]',
                  respondingIntent !== null ? 'cursor-wait opacity-70' : '',
                ]
                  .join(' ')
                  .trim()}
              >
                {respondingIntent === intent ? 'Saving…' : label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            These responses only update your private Verami guidance. Nothing is sent to the other
            member automatically.
          </p>
          {reportBlockHref ? (
            <a
              href={reportBlockHref}
              className="mt-2 inline-flex text-xs font-semibold text-rose-700 hover:text-rose-800"
            >
              Report or block this match
            </a>
          ) : null}
        </div>
      ) : null}

      <p className="mt-3 text-xs text-slate-500">
        {preview
          ? 'This preview matches the member-safe intro card. Internal notes and operator-only context stay out of view.'
          : 'This guidance is grounded in the current profile, message, and plan context Verami already has.'}
      </p>
    </article>
  );
}
