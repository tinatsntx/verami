import { useEffect, useMemo, useState } from 'react';

import {
  buildConciergeDraft,
  operatorPromptFamilyOptions,
  promptFamilyLabels,
  type ConciergeActionability,
  type ConciergeDraft,
  type ConciergePromptFamily,
  type MatchDossier,
  type MemberDossier,
} from '../../lib/conciergeActionability';

type ConciergeDraftCardProps = {
  match: MatchDossier | null;
  member: MemberDossier | null;
  actionability: ConciergeActionability | null;
};

export function ConciergeDraftCard({ match, member, actionability }: ConciergeDraftCardProps) {
  const families = useMemo(() => {
    const ordered = actionability
      ? [actionability.suggestedPromptFamily, ...operatorPromptFamilyOptions]
      : operatorPromptFamilyOptions;
    return Array.from(new Set(ordered)).filter((family) => {
      if (family === 'reflection_follow_up') {
        return Boolean(match?.plan?.isPast);
      }
      if (family === 'plan_confirmation_nudge') {
        return Boolean(match && (match.plan || match.conversation.reciprocalExchange));
      }
      return true;
    });
  }, [actionability, match]);

  const [selectedFamily, setSelectedFamily] = useState<ConciergePromptFamily>(
    families[0] ?? 'warm_intro',
  );
  const [draft, setDraft] = useState<ConciergeDraft | null>(null);
  const [draftText, setDraftText] = useState('');
  const [copyNotice, setCopyNotice] = useState<string | null>(null);

  useEffect(() => {
    setSelectedFamily(families[0] ?? 'warm_intro');
  }, [families]);

  useEffect(() => {
    if (!match) {
      setDraft(null);
      setDraftText('');
      return;
    }
    const nextDraft = buildConciergeDraft(selectedFamily, match, member, actionability);
    setDraft(nextDraft);
    setDraftText(nextDraft?.draft ?? '');
  }, [actionability, match, member, selectedFamily]);

  const generateDraft = () => {
    if (!match) {
      return;
    }
    const nextDraft = buildConciergeDraft(selectedFamily, match, member, actionability);
    setDraft(nextDraft);
    setDraftText(nextDraft?.draft ?? '');
    setCopyNotice(null);
  };

  const copyDraft = async () => {
    if (!draftText.trim()) {
      return;
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(draftText);
        setCopyNotice('Draft copied for concierge use.');
        return;
      }
    } catch (error) {
      console.error('copy failed', error);
    }
    setCopyNotice('Copy is unavailable in this browser session. Select the text manually.');
  };

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Assistive draft helper
          </p>
          <h3 className="text-lg font-semibold text-slate-900">Operator message support</h3>
          <p className="text-sm text-slate-600">
            Drafts are assistive only. Review and edit before using them in any concierge flow.
          </p>
        </div>
        {actionability ? (
          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">
            Recommended: {promptFamilyLabels[actionability.suggestedPromptFamily]}
          </span>
        ) : null}
      </div>

      {actionability ? (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Best draft posture
          </p>
          <p className="mt-1 text-sm text-slate-700">{actionability.operatorDraftPostureSummary}</p>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {families.map((family) => (
          <button
            key={family}
            type="button"
            onClick={() => setSelectedFamily(family)}
            className={[
              'rounded-md border px-3 py-1.5 text-xs font-semibold',
              selectedFamily === family
                ? 'border-[var(--verami-color-primary)] bg-[color:rgba(20,184,166,0.08)] text-[var(--verami-color-primary)]'
                : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400',
            ].join(' ')}
          >
            {promptFamilyLabels[family]}
          </button>
        ))}
      </div>

      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-slate-900">
              {draft?.title ?? promptFamilyLabels[selectedFamily]}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              {draft?.rationale ??
                actionability?.reasonSummary ??
                'Choose a draft family and generate a starting point.'}
            </p>
          </div>
          <button
            type="button"
            onClick={generateDraft}
            disabled={!match}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Generate draft
          </button>
        </div>

        <label className="mt-3 block">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Editable draft
          </span>
          <textarea
            value={draftText}
            onChange={(event) => setDraftText(event.target.value)}
            rows={7}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-sm text-slate-800"
            placeholder="Generate a draft to start from."
          />
        </label>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void copyDraft()}
            disabled={!draftText.trim()}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[var(--verami-color-primary)] hover:text-[var(--verami-color-primary)] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Copy for concierge
          </button>
          {copyNotice ? <span className="text-xs text-slate-500">{copyNotice}</span> : null}
        </div>
      </div>
    </article>
  );
}
