import type { ConciergeProfilerSlateCard } from "../../api/conciergeProfiler";

type Props = {
  cards: ConciergeProfilerSlateCard[];
  onSelect?(id: string): void;
  pendingId?: string | null;
  disabled?: boolean;
};

export function ConciergeSlate({ cards, onSelect, pendingId = null, disabled = false }: Props) {
  if (!cards.length) {
    return null;
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((card) => {
          const isPending = pendingId === card.id;
          const isDisabled = disabled || Boolean(pendingId && pendingId !== card.id) || isPending;
          const rawDistance = card.extras?.distanceKm;
          const distanceKm = typeof rawDistance === "number" ? rawDistance : null;

          return (
            <button
              key={card.id}
              type="button"
              onClick={() => {
                if (isDisabled) return;
                onSelect?.(card.id);
              }}
              disabled={isDisabled}
              className={`flex h-full flex-col gap-3 rounded-xl border p-4 text-left text-sm text-slate-700 shadow-sm transition ${
                isPending
                  ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                  : "border-slate-200 bg-slate-50 hover:border-indigo-400 hover:bg-white"
              } disabled:cursor-not-allowed disabled:opacity-80`}
            >
              <div className="flex items-center gap-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-100 text-sm font-semibold text-indigo-600">
                  {card.displayName.slice(0, 2).toUpperCase()}
                </div>
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-slate-900">{card.displayName}</span>
                  {typeof card.score === "number" ? (
                    <span className="text-xs text-slate-500">Reciprocal score {Math.round(card.score * 100)}%</span>
                  ) : null}
                </div>
              </div>
              {card.summary ? <p className="text-xs text-slate-600">{card.summary}</p> : null}
              {distanceKm !== null ? (
                <span className="text-xs text-slate-500">
                  {distanceKm} km away &bull; matched on your stated prefs
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
