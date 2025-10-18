import { useMemo, useState } from "react";

import type {
  ConciergeProfilerAnswer,
  ConciergeProfilerQuestion
} from "../../api/conciergeProfiler";

type Props = {
  question: ConciergeProfilerQuestion;
  busy?: boolean;
  onSubmit(answer: ConciergeProfilerAnswer): void;
};

export function ConciergeQuestion({ question, onSubmit, busy = false }: Props) {
  const [singleChoice, setSingleChoice] = useState<string>("");
  const [best, setBest] = useState<string>("");
  const [worst, setWorst] = useState<string>("");
  const cards = useMemo(() => {
    if (question.kind === "triad") {
      return question.cards ?? [];
    }
    return [];
  }, [question]);

  const disableActions = busy;

  const footer = (
    <p className="text-xs text-slate-500">
      We'll skip anything you already covered and keep questions under 15 seconds.
    </p>
  );

  if (question.kind === "single") {
    return (
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <header>
          <p className="text-sm font-medium text-slate-900">{question.text}</p>
        </header>
        <div className="flex flex-col gap-3">
          {question.choices.map((choice) => (
            <label
              key={choice}
              className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 shadow-sm transition hover:border-slate-300"
            >
              <input
                className="h-4 w-4 text-indigo-600 focus:ring-indigo-500"
                type="radio"
                name={question.id}
                disabled={disableActions}
                checked={singleChoice === choice}
                onChange={() => setSingleChoice(choice)}
                value={choice}
              />
              <span>{choice}</span>
            </label>
          ))}
        </div>
        <div className="flex items-center justify-between">
          {footer}
          <button
            type="button"
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={!singleChoice || disableActions}
            onClick={() => {
              if (!singleChoice) return;
              onSubmit({ id: question.id, kind: "single", choice: singleChoice });
              setSingleChoice("");
            }}
          >
            Continue
          </button>
        </div>
      </section>
    );
  }

  if (question.kind === "bestworst") {
    const canSubmit = Boolean(best && worst && best !== worst);
    return (
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <header>
          <p className="text-sm font-medium text-slate-900">{question.text}</p>
        </header>
        <div className="grid gap-3 sm:grid-cols-2">
          {question.choices.map((choice) => {
            const isBest = best === choice;
            const isWorst = worst === choice;
            return (
              <div
                key={choice}
                className={`flex flex-col gap-2 rounded-xl border px-3 py-3 text-sm shadow-sm transition ${
                  isBest
                    ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                    : isWorst
                    ? "border-rose-400 bg-rose-50 text-rose-700"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300"
                }`}
              >
                <span className="font-medium">{choice}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition hover:border-indigo-400 hover:text-indigo-600 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={disableActions || isBest}
                    onClick={() => {
                      setBest(choice);
                      if (worst === choice) {
                        setWorst("");
                      }
                    }}
                  >
                    Most like me
                  </button>
                  <button
                    type="button"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition hover:border-rose-400 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={disableActions || isWorst}
                    onClick={() => {
                      setWorst(choice);
                      if (best === choice) {
                        setBest("");
                      }
                    }}
                  >
                    Least like me
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex items-center justify-between">
          {footer}
          <button
            type="button"
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={!canSubmit || disableActions}
            onClick={() => {
              if (!canSubmit) return;
              onSubmit({ id: question.id, kind: "bestworst", most: best, least: worst });
              setBest("");
              setWorst("");
            }}
          >
            Continue
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <header>
        <p className="text-sm font-medium text-slate-900">{question.text}</p>
      </header>
      <div className="grid gap-4 sm:grid-cols-3">
        {(["A", "B", "C"] as const).map((choice, index) => {
          const card = cards[index];
          return (
            <button
              key={choice}
              type="button"
              className="flex h-full flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left text-sm text-slate-700 shadow-sm transition hover:border-indigo-400 hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
              disabled={disableActions}
              onClick={() => onSubmit({ id: question.id, kind: "triad", choice })}
            >
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-indigo-600">
                <span className="flex h-6 w-6 items-center justify-center rounded-full border border-indigo-300 bg-indigo-50">
                  {choice}
                </span>
                Pick closest fit
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm font-semibold text-slate-900">
                  {card?.displayName ?? `Option ${choice}`}
                </span>
                {card?.summary ? <p className="text-xs text-slate-600">{card.summary}</p> : null}
                {typeof card?.distanceKm === "number" ? (
                  <span className="text-xs text-slate-500">{card.distanceKm} km away</span>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>
      {footer}
    </section>
  );
}
