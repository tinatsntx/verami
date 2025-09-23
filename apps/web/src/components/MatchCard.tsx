import { useState } from "react";

export type MatchCardProps = {
  item: {
    id: string;
    score: number;
    reasons: string[];
    conflicts: string[];
    safeProfileSummary: {
      displayName?: string;
      city?: string;
    };
    explanations?: {
      personaNarrative?: string;
      personaReasons?: string[];
      personaConflicts?: string[];
    };
  };
};

export function MatchCard({ item }: MatchCardProps) {
  const [open, setOpen] = useState(false);

  const name = item.safeProfileSummary.displayName ?? "Potential match";
  const city = item.safeProfileSummary.city;

  return (
    <article
      className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:shadow-md focus-within:border-brand-500 focus-within:shadow-lg"
      tabIndex={-1}
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">{name}</h3>
          {city && <p className="text-sm text-slate-600">Based in {city}</p>}
        </div>
        <span className="rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-700">{Math.round(item.score)}</span>
      </header>

      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="inline-flex items-center gap-2 self-start rounded-md border border-slate-300 px-3 py-1 text-sm font-medium text-slate-700 transition hover:border-brand-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
        aria-expanded={open}
        aria-controls={`match-${item.id}-details`}
      >
        Why this match
        <span aria-hidden>{open ? "Hide" : "Show"}</span>
      </button>

      {open ? (
        <div id={`match-${item.id}-details`} className="space-y-3" aria-live="polite">
          <section>
            <h4 className="text-sm font-semibold text-slate-800">Reasons</h4>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {item.reasons.length ? item.reasons.map((reason) => <li key={reason}>{reason}</li>) : <li>No stored reasons yet.</li>}
            </ul>
          </section>
          <section>
            <h4 className="text-sm font-semibold text-slate-800">Conflicts</h4>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {item.conflicts.length ? item.conflicts.map((conflict) => <li key={conflict}>{conflict}</li>) : <li>No conflicts flagged.</li>}
            </ul>
          </section>
        </div>
      ) : null}
    </article>
  );
}

