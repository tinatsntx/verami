import { Link } from 'react-router-dom';

import type { DashboardWarmIntroPacket } from '../../api/dashboard';
import {
  buildIntroResolutionConciergePrompt,
  buildIntroResolutionModel,
} from '../../lib/introResolution';

type IntroResolutionCardProps = {
  packet: DashboardWarmIntroPacket;
  partnerName?: string | null;
  className?: string;
  title?: string;
  messagesHref?: string | null;
  conciergeHref?: string | null;
  reportBlockHref?: string | null;
};

function toneClasses(tone: ReturnType<typeof buildIntroResolutionModel>['tone']): string {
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

function primaryActionLabel(status: DashboardWarmIntroPacket['resolution']['status']): string | null {
  if (status === 'intro_pending_response') {
    return 'Review intro';
  }
  if (status === 'intro_waiting_on_other_member') {
    return 'Open match';
  }
  if (status === 'opener_ready' || status === 'intro_mutual_interest') {
    return 'Open messages';
  }
  if (status === 'opener_sent_or_chat_started') {
    return 'Go to messages';
  }
  return null;
}

export function IntroResolutionCard({
  packet,
  partnerName = null,
  className = '',
  title = 'Introduction status',
  messagesHref = null,
  conciergeHref = null,
  reportBlockHref = null,
}: IntroResolutionCardProps) {
  const model = buildIntroResolutionModel(packet, { partnerName });
  const conciergePrompt = buildIntroResolutionConciergePrompt(packet, { partnerName });
  const ctaLabel = messagesHref ? primaryActionLabel(model.status) : null;
  const showConciergeLink = Boolean(
    conciergeHref &&
      conciergePrompt &&
      (model.status === 'intro_help_requested' ||
        model.status === 'opener_ready' ||
        model.status === 'intro_mutual_interest' ||
        model.status === 'opener_sent_or_chat_started'),
  );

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
                toneClasses(model.tone),
              ].join(' ')}
            >
              {model.badgeLabel}
            </span>
            {packet.resolution.otherMemberResponded ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                Other member responded
              </span>
            ) : null}
            {packet.resolution.mutualInterest ? (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                Mutual interest
              </span>
            ) : null}
          </div>
        </div>
        {packet.resolution.conversationStartedAt ? (
          <span className="text-xs text-slate-500">
            Active since {new Date(packet.resolution.conversationStartedAt).toLocaleString()}
          </span>
        ) : null}
      </div>

      <div className="mt-3 space-y-1">
        <p className="text-sm font-semibold text-slate-900">{model.title}</p>
        <p className="text-sm text-slate-700">{model.summary}</p>
        {model.detail ? <p className="text-xs text-slate-500">{model.detail}</p> : null}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {messagesHref && ctaLabel ? (
          <Link
            to={messagesHref}
            className="inline-flex rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)]"
          >
            {ctaLabel}
          </Link>
        ) : null}
        {showConciergeLink && conciergeHref ? (
          <Link
            to={conciergeHref}
            className="inline-flex rounded-md bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95"
          >
            {model.status === 'opener_sent_or_chat_started'
              ? 'Draft the follow-up'
              : 'Ask concierge for an opener'}
          </Link>
        ) : null}
        {reportBlockHref ? (
          <Link
            to={reportBlockHref}
            className="inline-flex rounded-md text-xs font-semibold text-rose-700 hover:text-rose-800"
          >
            Report or block tools
          </Link>
        ) : null}
      </div>

      <p className="mt-3 text-xs text-slate-500">
        Safety, report, and manual-block tools stay available before the chat feels settled.
      </p>
    </article>
  );
}
