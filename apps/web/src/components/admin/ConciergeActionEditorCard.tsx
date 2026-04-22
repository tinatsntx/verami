import {
  conciergeActionStatusLabels,
  conciergeActionTypeLabels,
  conciergeActionTypeOptions,
  type ConciergeActionRecord,
  type ConciergeActionStatus,
  type ConciergeActionTargetType,
  type ConciergeActionType,
} from "../../lib/conciergeActionability";

export type ConciergeActionFormState = {
  actionType: ConciergeActionType;
  status: ConciergeActionStatus;
  summary: string;
  body: string;
  reasonTagsCsv: string;
  draftText: string;
  assignedTo: string;
};

type ConciergeActionEditorCardProps = {
  targetType: ConciergeActionTargetType;
  targetLabel: string;
  currentAction: ConciergeActionRecord | null;
  createMode: boolean;
  busy: boolean;
  form: ConciergeActionFormState;
  onChange: (next: Partial<ConciergeActionFormState>) => void;
  onSubmit: () => void;
  onReset: () => void;
};

const statusOptions: ConciergeActionStatus[] = [
  "needs_action",
  "waiting_on_member",
  "safety_review",
  "resolved",
  "closed",
];

export function ConciergeActionEditorCard({
  targetType,
  targetLabel,
  currentAction,
  createMode,
  busy,
  form,
  onChange,
  onSubmit,
  onReset,
}: ConciergeActionEditorCardProps) {
  const title = createMode || !currentAction ? "Create concierge action" : "Update concierge action";

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Action editor
          </p>
          <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
          <p className="text-sm text-slate-600">
            {targetType === "member" ? "Member target" : "Match target"} · {targetLabel || "No target selected"}
          </p>
        </div>
        {currentAction && !createMode ? (
          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
            Editing saved action
          </span>
        ) : (
          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
            New action thread
          </span>
        )}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Action type
          </span>
          <select
            value={form.actionType}
            onChange={(event) => onChange({ actionType: event.target.value as ConciergeActionType })}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          >
            {conciergeActionTypeOptions.map((option) => (
              <option key={option} value={option}>
                {conciergeActionTypeLabels[option]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Action status
          </span>
          <select
            value={form.status}
            onChange={(event) => onChange({ status: event.target.value as ConciergeActionStatus })}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          >
            {statusOptions.map((option) => (
              <option key={option} value={option}>
                {conciergeActionStatusLabels[option]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="mt-4 block text-sm text-slate-700">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Action summary
        </span>
        <input
          value={form.summary}
          onChange={(event) => onChange({ summary: event.target.value })}
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          placeholder="Short operator-facing summary"
        />
      </label>

      <div className="mt-4 grid gap-3 md:grid-cols-2">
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
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Reason tags
          </span>
          <input
            value={form.reasonTagsCsv}
            onChange={(event) => onChange({ reasonTagsCsv: event.target.value })}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
            placeholder="plan_pending, day_of_follow_through"
          />
        </label>
      </div>

      <label className="mt-4 block text-sm text-slate-700">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Internal notes
        </span>
        <textarea
          value={form.body}
          onChange={(event) => onChange({ body: event.target.value })}
          rows={4}
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800"
          placeholder="Why this action is open and what the operator should verify next."
        />
      </label>

      <label className="mt-4 block text-sm text-slate-700">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Assistive draft text
        </span>
        <textarea
          value={form.draftText}
          onChange={(event) => onChange({ draftText: event.target.value })}
          rows={5}
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800"
          placeholder="Optional concierge draft that stays internal until an operator decides to use it."
        />
      </label>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onSubmit}
          disabled={busy || !form.summary.trim()}
          className="rounded-md border border-[var(--verami-color-primary)] bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? "Saving..." : createMode || !currentAction ? "Create action" : "Save action"}
        </button>
        <button
          type="button"
          onClick={onReset}
          disabled={busy}
          className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          Reset form
        </button>
      </div>
    </article>
  );
}
