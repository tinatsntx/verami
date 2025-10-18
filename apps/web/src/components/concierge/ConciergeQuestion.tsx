import { useEffect, useMemo, useRef, useState } from "react";

import type {
  ConciergeProfilerAnswer,
  ConciergeProfilerQuestion
} from "../../api/conciergeProfiler";

type Props = {
  question: ConciergeProfilerQuestion;
  busy?: boolean;
  onSubmit(answer: ConciergeProfilerAnswer): void;
};

const BEST_WORST_AUTOSUBMIT_MS = 300;

export function ConciergeQuestion({ question, onSubmit, busy = false }: Props) {
  const [singleChoice, setSingleChoice] = useState<string>("");
  const [best, setBest] = useState<string>("");
  const [worst, setWorst] = useState<string>("");
  const autoSubmitRef = useRef<string | null>(null);

  const cards = useMemo(() => {
    if (question.kind === "triad") {
      return question.cards ?? [];
    }
    return [];
  }, [question]);

  const disableActions = busy;

  const footerText =
    question.kind === "single"
      ? "Select an answer to continue automatically."
      : question.kind === "bestworst"
      ? "Pick your most and least like you—we'll move on once both are set."
      : "Tap the card that fits best to keep things moving.";

  const footer = (
    <p className="text-xs text-slate-500">
      {footerText} We'll skip anything you already covered and keep questions under 15 seconds.
    </p>
  );

  useEffect(() => {
    setSingleChoice("");
    setBest("");
    setWorst("");
    autoSubmitRef.current = null;
  }, [question.id]);

  useEffect(() => {
    if (question.kind !== "bestworst") return;
    if (!best || !worst || best === worst) {
      autoSubmitRef.current = null;
      return;
    }
    if (disableActions) return;

    const key = `${question.id}:${best}|${worst}`;
    if (autoSubmitRef.current === key) {
      return;
    }
    autoSubmitRef.current = key;
    const timeout = window.setTimeout(() => {
      onSubmit({ id: question.id, kind: "bestworst", most: best, least: worst });
    }, BEST_WORST_AUTOSUBMIT_MS);
    return () => {
      window.clearTimeout(timeout);
      if (autoSubmitRef.current === key) {
        autoSubmitRef.current = null;
      }
    };
  }, [best, worst, question, disableActions, onSubmit]);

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
                onChange={() => {
                  setSingleChoice(choice);
                  if (!disableActions) {
                    onSubmit({ id: question.id, kind: "single", choice });
                  }
                }}
                value={choice}
              />
              <span>{choice}</span>
            </label>
          ))}
        </div>
        {footer}
      </section>
    );
  }

  if (question.kind === "bestworst") {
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
        {footer}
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
