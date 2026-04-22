import type {
  ConciergeActionRecord,
  WarmIntroAudience,
  WarmIntroWorkflowStatus,
} from '../../lib/conciergeActionability';
import { warmIntroWorkflowStatusLabels } from '../../lib/conciergeActionability';

export type IntroPacketFormState = {
  workflowStatus: WarmIntroWorkflowStatus;
  audience: WarmIntroAudience;
  summary: string;
  headline: string;
  whyThisCouldWorkText: string;
  conversationStarter: string;
  goodNextStep: string;
  safetyNote: string;
  internalNote: string;
  assignedTo: string;
  reasonTagsCsv: string;
};

type IntroPacketEditorCardProps = {
  targetLabel: string;
  currentPacket: ConciergeActionRecord | null;
  busy: boolean;
  form: IntroPacketFormState;
  onChange: (next: Partial<IntroPacketFormState>) => void;
  onSubmit: () => void;
  onReset: () => void;
};

const audienceLabels: Record<WarmIntroAudience, string> = {
  member_a: 'Member A only',
  member_b: 'Member B only',
  both: 'Both members',
};

export function IntroPacketEditorCard({
  targetLabel,
  currentPacket,
  busy,
  form,
  onChange,
  onSubmit,
  onReset,
}: IntroPacketEditorCardProps) {
  const editingSavedPacket = Boolean(currentPacket);

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Warm intro packet
          </p>
          <h3 className="text-lg font-semibold text-slate-900">
            {editingSavedPacket ? 'Edit member-facing intro' : 'Draft member-facing intro'}
          </h3>
          <p className="text-sm text-slate-600">
            {targetLabel || 'No match selected'} - member-safe guidance only. Internal notes stay
            private.
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
          {editingSavedPacket ? 'Saved packet' : 'New packet'}
        </span>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Member visibility
          </span>
          <select
            value={form.workflowStatus}
            onChange={(event) =>
              onChange({ workflowStatus: event.target.value as WarmIntroWorkflowStatus })
            }
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          >
            {Object.entries(warmIntroWorkflowStatusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Audience
          </span>
          <select
            value={form.audience}
            onChange={(event) => onChange({ audience: event.target.value as WarmIntroAudience })}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          >
            {Object.entries(audienceLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Assigned to
          </span>
          <input
            value={form.assignedTo}
            onChange={(event) => onChange({ assignedTo: event.target.value })}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
            placeholder="ops-admin-1"
          />
        </label>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Operator summary
          </span>
          <input
            value={form.summary}
            onChange={(event) => onChange({ summary: event.target.value })}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
            placeholder="Short internal summary for the queue"
          />
        </label>
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Reason tags
          </span>
          <input
            value={form.reasonTagsCsv}
            onChange={(event) => onChange({ reasonTagsCsv: event.target.value })}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
            placeholder="intro_ready, shared_fit"
          />
        </label>
      </div>

      <label className="mt-4 block text-sm text-slate-700">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Headline
        </span>
        <input
          value={form.headline}
          onChange={(event) => onChange({ headline: event.target.value })}
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          placeholder="What makes this match worth trying"
        />
      </label>

      <label className="mt-4 block text-sm text-slate-700">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Why this could work (1-3 bullets, one per line)
        </span>
        <textarea
          value={form.whyThisCouldWorkText}
          onChange={(event) => onChange({ whyThisCouldWorkText: event.target.value })}
          rows={4}
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800"
          placeholder={'Shared values around consistency\nBoth prefer low-pressure first plans'}
        />
      </label>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            A good first topic
          </span>
          <textarea
            value={form.conversationStarter}
            onChange={(event) => onChange({ conversationStarter: event.target.value })}
            rows={4}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800"
            placeholder="One concise opener that feels easy to answer."
          />
        </label>
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            What to do next
          </span>
          <textarea
            value={form.goodNextStep}
            onChange={(event) => onChange({ goodNextStep: event.target.value })}
            rows={4}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800"
            placeholder="One clear next step grounded in current match state."
          />
        </label>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Optional safety note
          </span>
          <textarea
            value={form.safetyNote}
            onChange={(event) => onChange({ safetyNote: event.target.value })}
            rows={3}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800"
            placeholder="Only include if it is safe and appropriate to show."
          />
        </label>
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Internal note
          </span>
          <textarea
            value={form.internalNote}
            onChange={(event) => onChange({ internalNote: event.target.value })}
            rows={3}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800"
            placeholder="Operator-only rationale or caution."
          />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onSubmit}
          disabled={
            busy ||
            !form.summary.trim() ||
            !form.headline.trim() ||
            !form.conversationStarter.trim() ||
            !form.goodNextStep.trim()
          }
          className="rounded-md border border-[var(--verami-color-primary)] bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? 'Saving...' : editingSavedPacket ? 'Save packet' : 'Create packet'}
        </button>
        <button
          type="button"
          onClick={onReset}
          disabled={busy}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Reset
        </button>
      </div>
    </article>
  );
}
