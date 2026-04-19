import { useEffect, useRef } from 'react';

type WarmIntroCardPacket = {
  id?: string | null;
  headline: string;
  whyThisCouldWork: string[];
  conversationStarter: string;
  goodNextStep: string;
  safetyNote?: string | null;
  updatedAt?: string | null;
};

type WarmIntroCardProps = {
  packet: WarmIntroCardPacket;
  className?: string;
  title?: string;
  preview?: boolean;
  onViewed?: () => void | Promise<void>;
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

export function WarmIntroCard({
  packet,
  className = '',
  title = 'Warm intro',
  preview = false,
  onViewed,
}: WarmIntroCardProps) {
  const viewedPacketIdRef = useRef<string | null>(null);
  const updatedAtLabel = formatUpdatedAt(packet.updatedAt);
  const whyBullets = packet.whyThisCouldWork.filter(Boolean).slice(0, 3);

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
            {preview ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                Member preview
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

      <p className="mt-3 text-xs text-slate-500">
        {preview
          ? 'This preview matches the member-safe intro card. Internal notes and operator-only context stay out of view.'
          : 'This guidance is grounded in the current profile, message, and plan context Verami already has.'}
      </p>
    </article>
  );
}
