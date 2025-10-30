import { formatDistance } from "../../utils/formatDistance";
import type { ConciergeProfilerSlateCard } from "../../api/conciergeProfiler";

const MILES_TO_KM = 1.60934;

type Props = {
  cards: ConciergeProfilerSlateCard[];
  insight?: string;
  onSelect?(id: string): void;
  pendingId?: string | null;
  disabled?: boolean;
};

export function ConciergeSlate({
  cards,
  insight,
  onSelect,
  pendingId = null,
  disabled = false
}: Props) {
  if (!cards.length) {
    return null;
  }

  const topCards = cards.slice(0, 3);

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <header className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold text-slate-900">Closest to your vibe?</h3>
        <p className="text-xs text-slate-500">
          Tap the match that resonates most. We&apos;ll use it to tune the intro shortlist.
        </p>
        {insight ? (
          <p className="text-xs font-medium text-indigo-600" aria-label="Why this matters">
            <span className="font-semibold">Why this matters:</span> {insight}
          </p>
        ) : null}
      </header>
      <div className="grid gap-4 sm:grid-cols-3">
        {topCards.map((card) => {
          const isPending = pendingId === card.id;
          const isDisabled = disabled || Boolean(pendingId && pendingId !== card.id) || isPending;
          const rawDistanceMiles =
            typeof card.extras?.distanceMiles === "number" ? card.extras.distanceMiles : null;
          const rawDistanceKm =
            typeof card.extras?.distanceKm === "number" ? card.extras.distanceKm : null;
          const distanceKm =
            rawDistanceMiles !== null
              ? rawDistanceMiles * MILES_TO_KM
              : rawDistanceKm !== null
              ? rawDistanceKm
              : null;
          const distanceLabel = distanceKm !== null ? formatDistance(distanceKm) : null;
          const photoUrl = card.photoUrl;
          const age = typeof card.age === "number" ? card.age : null;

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
              <div className="flex items-center gap-3">
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={card.displayName}
                    className="h-12 w-12 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-100 text-sm font-semibold text-indigo-600">
                    {card.displayName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="flex flex-col">
                  <span className="text-sm font-semibold text-slate-900">{card.displayName}</span>
                  {typeof card.score === "number" ? (
                    <span className="text-xs text-slate-500">
                      Reciprocal score {Math.round(card.score * 100)}%
                    </span>
                  ) : null}
                </div>
              </div>
              {card.summary ? <p className="text-xs text-slate-600">{card.summary}</p> : null}
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                {age !== null ? <span>{age}</span> : null}
                {distanceLabel ? <span>{distanceLabel}</span> : null}
              </div>
              <span className="text-xs text-slate-400">Matched on your stated prefs</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
