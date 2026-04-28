import {
  guidedNudgeWorkflowStatusLabels,
  operatorDraftOverrideReasonLabels,
  operatorDraftOverrideReasonOptions,
  operatorPromptFamilyOptions,
  promptFamilyLabels,
  type ConciergeActionRecord,
  type ConciergeActionability,
  type ConciergeDraft,
  type OperatorDraftOverrideReason,
  type ConciergePromptFamily,
} from '../../lib/conciergeActionability';

export type NudgeActionFormState = {
  workflowStatus: 'drafted' | 'copied' | 'sent_via_existing_channel' | 'dismissed';
  promptFamily: ConciergePromptFamily;
  overrideReason: OperatorDraftOverrideReason;
  summary: string;
  draftText: string;
  internalNote: string;
  assignedTo: string;
  reasonTagsCsv: string;
};

type NudgeActionCardProps = {
  currentAction: ConciergeActionRecord | null;
  actionability: ConciergeActionability | null;
  busy: boolean;
  form: NudgeActionFormState;
  draftPreview: ConciergeDraft | null;
  onChange: (next: Partial<NudgeActionFormState>) => void;
  onGenerateDraft: () => void;
  onSubmit: () => void;
  onReset: () => void;
};

export function NudgeActionCard({
  currentAction,
  actionability,
  busy,
  form,
  draftPreview,
  onChange,
  onGenerateDraft,
  onSubmit,
  onReset,
}: NudgeActionCardProps) {
  const editingSavedAction = Boolean(currentAction);
  const hasPromptFamilyOverride = Boolean(
    actionability && form.promptFamily !== actionability.suggestedPromptFamily,
  );

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Guided nudge loop
          </p>
          <h3 className="text-lg font-semibold text-slate-900">
            {editingSavedAction ? 'Update guided nudge' : 'Draft guided nudge'}
          </h3>
          <p className="text-sm text-slate-600">
            Assistive only. “Sent via existing channel” is a manual log state, not an automatic
            delivery.
          </p>
        </div>
        {actionability ? (
          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
            Recommended: {promptFamilyLabels[actionability.suggestedPromptFamily]}
          </span>
        ) : null}
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Workflow state
          </span>
          <select
            value={form.workflowStatus}
            onChange={(event) =>
              onChange({
                workflowStatus: event.target.value as NudgeActionFormState['workflowStatus'],
              })
            }
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          >
            {Object.entries(guidedNudgeWorkflowStatusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm text-slate-700">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Draft family
          </span>
          <select
            value={form.promptFamily}
            onChange={(event) =>
              onChange({ promptFamily: event.target.value as ConciergePromptFamily })
            }
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
          >
            {operatorPromptFamilyOptions.map((family) => (
              <option key={family} value={family}>
                {promptFamilyLabels[family]}
              </option>
            ))}
          </select>
        </label>
        {hasPromptFamilyOverride ? (
          <label className="text-sm text-slate-700">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
              Override reason
            </span>
            <select
              value={form.overrideReason}
              onChange={(event) =>
                onChange({ overrideReason: event.target.value as OperatorDraftOverrideReason })
              }
              className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
            >
              {operatorDraftOverrideReasonOptions.map((reason) => (
                <option key={reason} value={reason}>
                  {operatorDraftOverrideReasonLabels[reason]}
                </option>
              ))}
            </select>
          </label>
        ) : actionability ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-emerald-700">
              Draft provenance
            </span>
            <p className="mt-1 text-sm">Using the recommended draft family.</p>
          </div>
        ) : null}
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
            placeholder="Short internal summary for the nudge log"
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
            placeholder="early_exchange_building, momentum_at_risk"
          />
        </label>
      </div>

      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
              Recommended rationale
            </p>
            <p className="mt-1 text-sm text-slate-700">
              {draftPreview?.rationale ??
                actionability?.reasonSummary ??
                'Select a nudge family to draft from.'}
            </p>
            {actionability ? (
              <p className="mt-2 text-xs text-slate-500">
                Best draft posture: {actionability.operatorDraftPostureSummary}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onGenerateDraft}
            disabled={busy}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Generate draft
          </button>
        </div>
      </div>

      <label className="mt-4 block text-sm text-slate-700">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Editable nudge text
        </span>
        <textarea
          value={form.draftText}
          onChange={(event) => onChange({ draftText: event.target.value })}
          rows={6}
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800"
          placeholder="Assistive nudge text stays internal until an operator manually uses it."
        />
      </label>

      <label className="mt-4 block text-sm text-slate-700">
        <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
          Internal note
        </span>
        <textarea
          value={form.internalNote}
          onChange={(event) => onChange({ internalNote: event.target.value })}
          rows={3}
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800"
          placeholder="Why this nudge is ready or why it should stay on hold."
        />
      </label>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onSubmit}
          disabled={busy || !form.summary.trim() || !form.draftText.trim()}
          className="rounded-md border border-[var(--verami-color-primary)] bg-[var(--verami-color-primary)] px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? 'Saving...' : editingSavedAction ? 'Save nudge log' : 'Create nudge log'}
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
