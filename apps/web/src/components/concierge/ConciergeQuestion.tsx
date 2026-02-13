import { useEffect, useMemo, useRef, useState } from "react";
import { formatDistance } from "../../utils/formatDistance";

import type {
  ConciergeProfilerAnswer,
  ConciergeProfilerQuestion
} from "../../api/conciergeProfiler";

const MILES_TO_KM = 1.60934;
type Props = {
  question: ConciergeProfilerQuestion;
  busy?: boolean;
  insight?: string;
  infoGain?: number;
  onSkip?: (question: ConciergeProfilerQuestion, reason?: "user" | "duplicate") => void;
  onSubmit(answer: ConciergeProfilerAnswer): void;
};

const BEST_WORST_AUTOSUBMIT_MS = 300;

function normalizeInfoGain(infoGain?: number) {
  if (typeof infoGain !== "number" || Number.isNaN(infoGain)) {
    return null;
  }
  if (!Number.isFinite(infoGain)) {
    return null;
  }
  if (infoGain <= 0) {
    return 0;
  }
  return infoGain;
}

export function ConciergeQuestion({ question, onSubmit, onSkip, busy = false, insight, infoGain }: Props) {
  const [singleChoice, setSingleChoice] = useState<string>("");
  const [bestChoice, setBestChoice] = useState<string>("");
  const [worstChoice, setWorstChoice] = useState<string>("");
  const autoSubmitRef = useRef<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const cards = useMemo(() => (question.kind === "triad" ? question.cards ?? [] : []), [question]);

  const disableActions = busy || isSubmitting;
  const isDealbreaker = Boolean(question.dealbreaker);
  const isOptional = !isDealbreaker && question.optional === true;
  const optionalLabel = isDealbreaker ? "Key signal" : isOptional ? "Optional" : "Required";

  const footerText =
    question.kind === "single"
      ? "Select an answer to continue automatically."
      : question.kind === "bestworst"
      ? "Pick your most and least like you - we'll move on once both are set."
      : "Tap the card that fits best to keep things moving.";

  const footer = (
    <p className="text-xs text-slate-500">
      {footerText} We'll skip anything you already covered and stay focused on the essentials.
    </p>
  );
  const canSkip = Boolean(onSkip && !isDealbreaker && !question.dealbreaker);

  const normalizedInfoGain = normalizeInfoGain(infoGain);
  const infoGainPercent =
    normalizedInfoGain === null
      ? null
      : Math.round(Math.max(0, Math.min(normalizedInfoGain, 1)) * 1000) / 10;

  useEffect(() => {
    setSingleChoice("");
    setBestChoice("");
    setWorstChoice("");
    autoSubmitRef.current = null;
    setIsSubmitting(false);
  }, [question.id]);

  useEffect(() => {
    if (!busy) {
      setIsSubmitting(false);
    }
  }, [busy]);

  const submitBestWorst = (nextBest: string, nextWorst: string) => {
    if (!nextBest || !nextWorst || nextBest === nextWorst) {
      return;
    }
    const signature = `${question.id}:${nextBest}|${nextWorst}`;
    if (autoSubmitRef.current === signature) {
      return;
    }
    if (disableActions) {
      return;
    }
    autoSubmitRef.current = signature;
    setIsSubmitting(true);
    window.setTimeout(() => {
      onSubmit({ id: question.id, kind: "bestworst", most: nextBest, least: nextWorst });
    }, BEST_WORST_AUTOSUBMIT_MS);
  };

  const renderHeader = (title: string) => (
    <header className="flex items-start justify-between gap-3">
      <div>
        <p className="text-sm font-medium text-slate-900">{title}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
              isDealbreaker
                ? "bg-rose-100 text-rose-600"
                : isOptional
                ? "bg-slate-100 text-slate-500"
                : "bg-slate-200 text-slate-600"
            }`}
          >
            {optionalLabel}
          </span>
          {typeof question.estimatedSeconds === "number" ? (
            <span className="text-[11px] uppercase tracking-wide text-slate-400">
              {question.estimatedSeconds}s
            </span>
          ) : null}
          {infoGainPercent !== null ? (
            <span className="inline-flex items-center rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
              +{infoGainPercent.toFixed(1)}% lift
            </span>
          ) : null}
        </div>
      </div>
    </header>
  );

  if (question.kind === "single") {
    return (
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        {renderHeader(question.text)}
        {insight ? (
          <p className="text-xs font-medium text-indigo-600" aria-label="Why this matters">
            <span className="font-semibold">Why this matters:</span> {insight}
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          {question.choices.map((choice) => (
            <button
              key={choice}
              type="button"
              className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium shadow-sm transition ${
                singleChoice === choice
                  ? "border-indigo-500 bg-indigo-50 text-indigo-700"
                  : "border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50"
              }`}
              disabled={disableActions}
              onClick={() => {
                if (disableActions) return;
                setSingleChoice(choice);
                setIsSubmitting(true);
                onSubmit({ id: question.id, kind: "single", choice });
              }}
            >
              <span>{choice}</span>
              <span
                aria-hidden="true"
                className={`h-3 w-3 rounded-full ${
                  singleChoice === choice ? "bg-indigo-500" : "bg-slate-200"
                }`}
              />
            </button>
          ))}
        </div>
        {footer}
        {canSkip ? (
          <button
            type="button"
            className="inline-flex rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={disableActions}
            onClick={() => onSkip?.(question, "user")}
          >
            Skip this question
          </button>
        ) : null}
      </section>
    );
  }

  if (question.kind === "bestworst") {
    return (
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        {renderHeader(question.text)}
        {insight ? (
          <p className="text-xs font-medium text-indigo-600" aria-label="Why this matters">
            <span className="font-semibold">Why this matters:</span> {insight}
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          {question.choices.map((choice) => {
            const isBest = bestChoice === choice;
            const isWorst = worstChoice === choice;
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
                      const nextBest = choice;
                      const nextWorst = worstChoice === choice ? "" : worstChoice;
                      setBestChoice(nextBest);
                      if (worstChoice === choice) {
                        setWorstChoice("");
                      }
                      submitBestWorst(nextBest, nextWorst);
                    }}
                  >
                    Most like me
                  </button>
                  <button
                    type="button"
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition hover:border-rose-400 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={disableActions || isWorst}
                    onClick={() => {
                      const nextWorst = choice;
                      const nextBest = bestChoice === choice ? "" : bestChoice;
                      setWorstChoice(nextWorst);
                      if (bestChoice === choice) {
                        setBestChoice("");
                      }
                      submitBestWorst(nextBest, nextWorst);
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
        {canSkip ? (
          <button
            type="button"
            className="inline-flex rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={disableActions}
            onClick={() => onSkip?.(question, "user")}
          >
            Skip this question
          </button>
        ) : null}
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {renderHeader(question.text)}
      {insight ? (
        <p className="text-xs font-medium text-indigo-600" aria-label="Why this matters">
          <span className="font-semibold">Why this matters:</span> {insight}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-3">
        {(["A", "B", "C"] as const).map((choice, index) => {
          const card = cards[index];
          const rawDistanceMiles =
            typeof card?.extras?.distanceMiles === "number" ? (card.extras.distanceMiles as number) : null;
          const rawDistanceKm =
            typeof card?.distanceKm === "number"
              ? card.distanceKm
              : typeof card?.extras?.distanceKm === "number"
              ? (card.extras.distanceKm as number)
              : null;
          const distanceKm =
            rawDistanceMiles !== null
              ? rawDistanceMiles * MILES_TO_KM
              : rawDistanceKm !== null
              ? rawDistanceKm
              : null;
          const distanceLabel = distanceKm !== null ? formatDistance(distanceKm) : null;
          return (
            <button
              key={choice}
              type="button"
              className="flex h-full flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-left text-sm text-slate-700 shadow-sm transition hover:border-indigo-400 hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
              disabled={disableActions}
              onClick={() => {
                if (disableActions) return;
                setIsSubmitting(true);
                onSubmit({ id: question.id, kind: "triad", choice });
              }}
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
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  {typeof card?.age === "number" ? <span>{card.age}</span> : null}
                  {distanceLabel ? <span>{distanceLabel}</span> : null}
                </div>
              </div>
              {card?.photoUrl ? (
                <img
                  src={card.photoUrl}
                  alt={card.displayName ?? `Option ${choice}`}
                  className="h-24 w-full rounded-lg object-cover"
                />
              ) : null}
            </button>
          );
        })}
      </div>
      {footer}
      {canSkip ? (
        <button
          type="button"
          className="inline-flex rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={disableActions}
          onClick={() => onSkip?.(question, "user")}
        >
          Skip this question
        </button>
      ) : null}
    </section>
  );
}

