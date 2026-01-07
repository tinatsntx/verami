import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ConciergeProfilerAnswer } from "../../api/conciergeProfiler";
import {
  postConciergeTurn,
  type ConciergeTurn,
  type ConciergeTurnAnswerValue,
  type ConciergeTurnEvent,
  type ConciergeTurnFollowUp,
} from "../../api/conciergeTurn";
import { HttpError } from "../../api/http";
import { ConciergeQuestion } from "../../components/concierge/ConciergeQuestion";
import { ConciergeSlate } from "../../components/concierge/ConciergeSlate";
import { useSession } from "../../hooks/useSession";
import { formatDistance } from "../../utils/formatDistance";

const STATE_TOKEN_STORAGE_KEY = "verami:concierge-turn-token";

function readStoredStateToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(STATE_TOKEN_STORAGE_KEY);
}

function persistStateToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) {
    window.sessionStorage.setItem(STATE_TOKEN_STORAGE_KEY, token);
  } else {
    window.sessionStorage.removeItem(STATE_TOKEN_STORAGE_KEY);
  }
}

function answerToValue(answer: ConciergeProfilerAnswer): ConciergeTurnAnswerValue {
  if (answer.kind === "bestworst") {
    return { kind: "bestworst", most: answer.most, least: answer.least };
  }
  if (answer.kind === "triad") {
    return { kind: "triad", choice: answer.choice };
  }
  return { kind: "single", choice: answer.choice };
}

function formatIntent(intent: unknown): string | null {
  if (typeof intent !== "string") return null;
  switch (intent) {
    case "long_term":
      return "Serious, long-term partnership";
    case "casual":
      return "Casual connection";
    case "exploring":
      return "Exploring what's possible";
    default:
      return intent;
  }
}

function formatAgeRange(range: unknown): string | null {
  if (!range || typeof range !== "object") return null;
  const record = range as Record<string, unknown>;
  const min = typeof record.min === "number" ? record.min : null;
  const max = typeof record.max === "number" ? record.max : null;
  if (min == null && max == null) return null;
  if (min != null && max != null) return `Ages ${min}-${max}`;
  if (min != null) return `Min age ${min}`;
  if (max != null) return `Max age ${max}`;
  return null;
}

function formatLifestyle(lifestyle: unknown): string | null {
  if (!lifestyle || typeof lifestyle !== "object") return null;
  const record = lifestyle as Record<string, unknown>;
  const smoking = typeof record.smoking === "string" ? record.smoking : null;
  const drinking = typeof record.drinking === "string" ? record.drinking : null;
  const parts = [];
  if (smoking) parts.push(`Smoking: ${smoking}`);
  if (drinking) parts.push(`Drinking: ${drinking}`);
  return parts.length ? parts.join(" / ") : null;
}

function formatKidsPreference(family: unknown): string | null {
  if (!family || typeof family !== "object") return null;
  const record = family as Record<string, unknown>;
  const wantsKids = typeof record.wants_kids === "string" ? record.wants_kids : null;
  if (!wantsKids) return null;
  if (wantsKids === "yes") return "Wants kids";
  if (wantsKids === "no") return "Doesn't want kids";
  if (wantsKids === "open") return "Open to kids";
  return wantsKids;
}

function SnapshotSummary({ snapshot }: { snapshot: Record<string, unknown> }) {
  const valuesMap = typeof snapshot.valuesMap === "object" && snapshot.valuesMap !== null ? snapshot.valuesMap : null;
  if (!valuesMap || typeof valuesMap !== "object") {
    return null;
  }
  const record = valuesMap as Record<string, unknown>;
  const intent = formatIntent(record.intent);
  const distance =
    typeof record.distance_km === "number" ? formatDistance(record.distance_km) : null;
  const ageRange = formatAgeRange(record.age_range);
  const lifestyle = formatLifestyle(record.lifestyle);
  const kids = formatKidsPreference(record.family);

  const items = [
    { label: "Intent", value: intent },
    { label: "Distance", value: distance },
    { label: "Age range", value: ageRange },
    { label: "Lifestyle", value: lifestyle },
    { label: "Family plans", value: kids },
  ].filter((item) => item.value);

  if (!items.length) {
    return <p className="text-sm text-slate-500">Your snapshot is ready, but there are no highlighted fields yet.</p>;
  }

  return (
    <dl className="grid gap-3 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{item.label}</dt>
          <dd className="mt-1 text-sm font-medium text-slate-900">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ConciergeTurnPage() {
  const { status } = useSession();
  const [turn, setTurn] = useState<ConciergeTurn | null>(null);
  const [stateToken, setStateToken] = useState<string | null>(() => readStoredStateToken());
  const [confidence, setConfidence] = useState(0);
  const [missingSignals, setMissingSignals] = useState<string[]>([]);
  const [followUps, setFollowUps] = useState<ConciergeTurnFollowUp[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; requestId?: string | null } | null>(null);

  const lastEventRef = useRef<ConciergeTurnEvent | null>(null);
  const startRequestedRef = useRef(false);

  const flowClosed = turn?.type === "done";
  const confidencePct = useMemo(() => {
    const bounded = Math.max(0, Math.min(confidence, 1));
    const safeValue = flowClosed ? bounded : Math.min(bounded, 0.99);
    return Math.round(safeValue * 100);
  }, [confidence, flowClosed]);

  const executeTurn = useCallback(
    async (event: ConciergeTurnEvent, overrideToken?: string | null) => {
      setBusy(true);
      setError(null);
      try {
        const response = await postConciergeTurn(event, overrideToken ?? stateToken, {
          client: "web",
        });
        setTurn(response.turn);
        setConfidence(Number(response.confidence?.overall ?? 0));
        setMissingSignals(response.missingSignals ?? []);
        setFollowUps(response.followUps ?? []);
        const nextToken = response.stateToken ?? null;
        setStateToken(nextToken);
        persistStateToken(nextToken);
      } catch (err) {
        let message = "Concierge is unavailable. Please retry.";
        let requestId: string | null = null;
        if (err instanceof HttpError) {
          if (err.response.status === 401 || err.response.status === 403) {
            message = "Please sign in again to continue with the concierge.";
          }
          requestId = err.response.headers.get("X-Request-Id");
          try {
            const body = (await err.response.json()) as { requestId?: string };
            if (body?.requestId) {
              requestId = body.requestId;
            }
          } catch {
            // ignore parse failures
          }
        }
        setError({ message, requestId });
      } finally {
        setBusy(false);
      }
    },
    [stateToken],
  );

  useEffect(() => {
    if (status !== "authenticated") return;
    if (startRequestedRef.current) return;
    startRequestedRef.current = true;
    const storedToken = readStoredStateToken();
    setStateToken(storedToken);
    const event: ConciergeTurnEvent = { type: "start" };
    lastEventRef.current = event;
    void executeTurn(event, storedToken);
  }, [status, executeTurn]);

  const currentQuestion = turn?.type === "question" ? turn.question : null;
  const currentSlate = turn?.type === "slate" ? turn.slate : turn?.type === "done" ? turn.slate ?? null : null;
  const snapshot = turn?.type === "done" ? turn.snapshot : null;
  const explanations = turn?.type === "done" && turn.explanations ? turn.explanations : [];

  const handleSkip = useCallback(() => {
    if (!currentQuestion || busy) return;
    const event: ConciergeTurnEvent = { type: "skip", questionId: currentQuestion.id };
    lastEventRef.current = event;
    void executeTurn(event);
  }, [currentQuestion, busy, executeTurn]);

  const handleAnswer = useCallback(
    (answer: ConciergeProfilerAnswer) => {
      const event: ConciergeTurnEvent = {
        type: "answer",
        questionId: answer.id,
        value: answerToValue(answer),
      };
      lastEventRef.current = event;
      void executeTurn(event);
    },
    [executeTurn],
  );

  const handleRetry = useCallback(() => {
    if (busy) return;
    const event = lastEventRef.current ?? { type: "start" };
    void executeTurn(event, stateToken);
  }, [busy, executeTurn, stateToken]);

  return (
    <div className="min-h-screen bg-slate-50">
      <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-10">
        <div className="space-y-2">
          <p className="text-sm font-semibold uppercase tracking-widest text-indigo-500">Concierge</p>
          <h1 className="text-3xl font-semibold text-slate-900">AI Matchmaker</h1>
          <p className="max-w-2xl text-base text-slate-600">
            Answer one question at a time and we&apos;ll shape your profile and match slate in real time.
          </p>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Confidence</p>
              <p className="mt-1 text-3xl font-semibold text-slate-900">{confidencePct}%</p>
            </div>
            <div className="max-w-md text-sm text-slate-600">
              {missingSignals.length ? (
                <p>
                  To improve matches, confirm one of these:{" "}
                  <span className="font-medium text-slate-900">
                    {missingSignals.slice(0, 4).join(", ")}
                  </span>
                  .
                </p>
              ) : (
                <p>We have the core signals we need to start matching.</p>
              )}
            </div>
          </div>
          {followUps.length ? (
            <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50 p-4 text-sm text-slate-600">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Suggested follow-ups</p>
              <ul className="mt-2 list-disc space-y-1 pl-4">
                {followUps.slice(0, 3).map((item) => (
                  <li key={item.id}>{item.text}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>

        {error ? (
          <section className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-700 shadow-sm">
            <p className="text-sm font-semibold">{error.message}</p>
            {error.requestId ? (
              <p className="mt-2 text-xs text-rose-600">Request ID: {error.requestId}</p>
            ) : null}
            <button
              type="button"
              className="mt-4 inline-flex items-center justify-center rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-60"
              onClick={handleRetry}
              disabled={busy}
            >
              Retry
            </button>
          </section>
        ) : null}

        <section className="space-y-4">
          {currentQuestion ? (
            <>
              <ConciergeQuestion
                question={currentQuestion}
                onSubmit={handleAnswer}
                onSkip={() => handleSkip()}
                busy={busy}
              />
              <div className="flex items-center justify-end">
                <button
                  type="button"
                  className="rounded-full border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                  onClick={handleSkip}
                  disabled={busy}
                >
                  Skip question
                </button>
              </div>
            </>
          ) : null}

          {currentSlate ? (
            <ConciergeSlate cards={currentSlate} />
          ) : null}

          {flowClosed && snapshot ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-col gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Profile snapshot</p>
                  <h2 className="text-lg font-semibold text-slate-900">Your values map</h2>
                </div>
                <SnapshotSummary snapshot={snapshot} />
                {explanations.length ? (
                  <div className="rounded-xl border border-slate-100 bg-slate-50 p-4 text-sm text-slate-600">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Why we stopped</p>
                    <ul className="mt-2 list-disc space-y-1 pl-4">
                      {explanations.map((line, index) => (
                        <li key={`${line}-${index}`}>{line}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      </main>
    </div>
  );
}
