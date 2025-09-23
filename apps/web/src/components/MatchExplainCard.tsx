import type { ReactNode } from "react";

type MatchExplainCardProps = {
  narrative?: string;
  reasons?: string[];
  conflicts?: string[];
};

function renderList(items: string[] | undefined, fallback: string): ReactNode {
  if (!items?.length) {
    return <li>{fallback}</li>;
  }
  return items.map((item) => <li key={item}>{item}</li>);
}

export function MatchExplainCard({ narrative, reasons, conflicts }: MatchExplainCardProps) {
  const hasNarrative = typeof narrative === "string" && narrative.trim().length > 0;
  const trimmedNarrative = hasNarrative ? narrative.trim() : null;
  return (
    <article className="rounded-lg border border-brand-100 bg-brand-50/60 p-4 text-sm text-slate-800 shadow-sm">
      {trimmedNarrative ? (
        <p className="mb-3 whitespace-pre-line text-base leading-relaxed text-brand-900">{trimmedNarrative}</p>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2">
        <section>
          <h4 className="text-sm font-semibold text-brand-900">Why this match</h4>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {renderList(reasons, "The matchmaker didn’t share specific highlights yet.")}
          </ul>
        </section>
        <section>
          <h4 className="text-sm font-semibold text-brand-900">Potential friction</h4>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {renderList(conflicts, "No concerns surfaced from the current details.")}
          </ul>
        </section>
      </div>
    </article>
  );
}
