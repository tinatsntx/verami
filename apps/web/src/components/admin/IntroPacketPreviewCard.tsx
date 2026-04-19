import { WarmIntroCard } from '../member/WarmIntroCard';
import type { ConciergeActionRecord, ConciergeActionTimelineEvent } from '../../lib/conciergeActionability';

type IntroPacketPreviewCardProps = {
  packet: ConciergeActionRecord | null;
  viewedEvent: ConciergeActionTimelineEvent | null;
};

export function IntroPacketPreviewCard({ packet, viewedEvent }: IntroPacketPreviewCardProps) {
  if (!packet?.warmIntro) {
    return (
      <article className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Member preview
          </p>
          <h3 className="text-lg font-semibold text-slate-900">Warm intro preview</h3>
          <p className="text-sm text-slate-600">
            Save a warm intro packet to preview exactly what the member would see.
          </p>
        </div>
      </article>
    );
  }

  return (
    <div className="space-y-3">
      <WarmIntroCard
        packet={{
          id: packet.id,
          status: packet.warmIntro.status,
          audience: packet.warmIntro.audience,
          headline: packet.warmIntro.headline,
          whyThisCouldWork: packet.warmIntro.whyThisCouldWork,
          conversationStarter: packet.warmIntro.conversationStarter,
          goodNextStep: packet.warmIntro.goodNextStep,
          safetyNote: packet.warmIntro.safetyNote,
          updatedAt: packet.updatedAt,
          viewerState: {
            lifecycleStatus: 'intro_pending_view',
            viewedAt: null,
            responseIntent: null,
            respondedAt: null,
          },
          resolution: {
            status: 'intro_pending_response',
            waitingOn: 'viewer',
            otherMemberResponded: false,
            otherMemberViewedAt: null,
            otherMemberRespondedAt: null,
            mutualInterest: false,
            openerReady: false,
            openerSentOrChatStarted: false,
            viewerAskedForHelp: false,
            closedReason: null,
            conversationStartedAt: null,
            lastMessageAt: null,
          },
        }}
        preview
      />
      <article className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Preview meta
        </p>
        <div className="mt-2 space-y-1">
          <p>
            Audience: <span className="font-semibold text-slate-900">{packet.warmIntro.audience}</span>
          </p>
          <p>
            Workflow: <span className="font-semibold text-slate-900">{packet.warmIntro.status}</span>
          </p>
          <p>
            Last operator update:{' '}
            <span className="font-semibold text-slate-900">
              {new Date(packet.updatedAt).toLocaleString()}
            </span>
          </p>
          <p>
            Viewed in app:{' '}
            <span className="font-semibold text-slate-900">
              {viewedEvent ? new Date(viewedEvent.createdAt).toLocaleString() : 'Not logged yet'}
            </span>
          </p>
        </div>
      </article>
    </div>
  );
}
