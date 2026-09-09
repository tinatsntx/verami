import { ChatBubbleLeftRightIcon, EnvelopeIcon } from "@heroicons/react/24/outline";

export function CommunicationPreferences() {
  return (
    <div className="mt-4 grid gap-4">
      <div className="flex items-start gap-3 rounded-2xl border border-slate-200 p-4">
        <EnvelopeIcon className="mt-1 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-slate-900">Email updates</h3>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">Email preferences can’t be changed on this page yet. Contact support for help with your subscription.</p>
          <a href="mailto:support@verami.app" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline underline-offset-4">Contact support</a>
        </div>
      </div>
      <div className="flex items-start gap-3 rounded-2xl border border-slate-200 p-4">
        <ChatBubbleLeftRightIcon className="mt-1 h-5 w-5 shrink-0 text-brand-600" aria-hidden="true" />
        <div>
          <h3 className="text-base font-semibold text-slate-900">Text messages</h3>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">To stop texts, reply STOP to a Verami message. Reply HELP for assistance.</p>
        </div>
      </div>
    </div>
  );
}
