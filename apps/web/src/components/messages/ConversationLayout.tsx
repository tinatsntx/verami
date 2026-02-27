import { type ReactNode, useState } from "react";

type ConversationLayoutProps = {
  conversationList: ReactNode;
  threadHeader: ReactNode;
  threadContent: ReactNode;
  composer: ReactNode;
  utilities: ReactNode;
  utilitiesButtonLabel?: string;
};

export function ConversationLayout({
  conversationList,
  threadHeader,
  threadContent,
  composer,
  utilities,
  utilitiesButtonLabel = "Starters & Drafts",
}: ConversationLayoutProps) {
  const [mobileUtilitiesOpen, setMobileUtilitiesOpen] = useState(false);

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-white/70 bg-white/85 p-3 shadow-[0_12px_30px_rgba(15,23,42,0.06)] lg:hidden">
        {conversationList}
      </div>

      <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)_21rem]">
        <aside className="hidden min-h-[70vh] rounded-3xl border border-white/70 bg-white/85 p-3 shadow-[0_12px_30px_rgba(15,23,42,0.06)] lg:block">
          {conversationList}
        </aside>

        <section className="relative min-h-[70vh] overflow-hidden rounded-3xl border border-white/70 bg-white/90 shadow-[0_16px_40px_rgba(15,23,42,0.08)]">
          <div className="grid h-full min-h-[70vh] grid-rows-[auto_minmax(0,1fr)_auto]">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-white/95 px-4 py-3">
              {threadHeader}
              <button
                type="button"
                onClick={() => setMobileUtilitiesOpen(true)}
                className="inline-flex shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] lg:hidden"
              >
                {utilitiesButtonLabel}
              </button>
            </div>

            <div className="relative min-h-0">{threadContent}</div>

            <div className="border-t border-slate-200 bg-white/95">{composer}</div>
          </div>
        </section>

        <aside className="hidden min-h-[70vh] rounded-3xl border border-white/70 bg-white/85 p-3 shadow-[0_12px_30px_rgba(15,23,42,0.06)] lg:block">
          {utilities}
        </aside>
      </div>

      {mobileUtilitiesOpen ? (
        <div className="fixed inset-0 z-50 bg-slate-900/45 lg:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            aria-label="Close utilities panel"
            className="absolute inset-0 h-full w-full cursor-default"
            onClick={() => setMobileUtilitiesOpen(false)}
          />
          <aside className="absolute right-0 top-0 h-full w-[min(92vw,24rem)] overflow-y-auto border-l border-slate-200 bg-white p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold text-slate-900">{utilitiesButtonLabel}</p>
              <button
                type="button"
                onClick={() => setMobileUtilitiesOpen(false)}
                className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
            {utilities}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
