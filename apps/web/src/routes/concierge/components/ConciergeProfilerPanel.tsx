import { useEffect, useMemo, useRef, useState } from "react";

import {
  buildProfilerFormPayload,
  postConciergeTurn,
  type ConciergeProfilerAnswer,
  type ConciergeProfilerQuestion,
  type ConciergeProfilerSlateCard
} from "../../../api/conciergeProfiler";
import type { IntakeDraft } from "../../../schemas/intake";
import { ConciergeQuestion } from "../../../components/concierge/ConciergeQuestion";
import { ConciergeSlate } from "../../../components/concierge/ConciergeSlate";

type Props = {
  intakeDraft: IntakeDraft;
};

type TurnState = {
  message: string;
  question: ConciergeProfilerQuestion | null;
  slate: ConciergeProfilerSlateCard[] | null;
  confidence: number;
};

export function ConciergeProfilerPanel({ intakeDraft }: Props) {
  const [stateToken, setStateToken] = useState<string | null>(null);
  const [turn, setTurn] = useState<TurnState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const formPayload = useMemo(() => buildProfilerFormPayload(intakeDraft), [intakeDraft]);
  const formSignature = useMemo(() => JSON.stringify(formPayload), [formPayload]);
  const previousFormSignature = useRef<string | null>(null);

  const sessionId = useMemo(() => {
    if (typeof window === "undefined") {
      return `sess_${Math.random().toString(36).slice(2)}`;
    }
    const STORAGE_KEY = "duet:concierge-profiler-session";
    const existing = window.sessionStorage.getItem(STORAGE_KEY);
    if (existing) return existing;
    const created = `sess_${cryptoRandomId()}`;
    window.sessionStorage.setItem(STORAGE_KEY, created);
    return created;
  }, []);

  useEffect(() => {
    if (previousFormSignature.current && previousFormSignature.current === formSignature) {
      return;
    }
    previousFormSignature.current = formSignature;
    setStateToken(null);
    void fetchNextTurn({ reset: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formSignature]);

  async function fetchNextTurn(options?: { answer?: ConciergeProfilerAnswer; reset?: boolean }) {
    setLoading(true);
    setError(null);
    try {
      const payload = {
        sessionId,
        stateToken: options?.reset ? null : stateToken,
        formData: !stateToken || options?.reset ? formPayload : undefined,
        answer: options?.answer
      };
      const response = await postConciergeTurn(payload);
      setStateToken(response.stateToken ?? null);
      setTurn({
        message: response.message,
        question: response.question ?? null,
        slate: response.slate ?? null,
        confidence: response.confidence
      });
    } catch (err) {
      console.error("concierge profiler turn error:", err);
      setError("We hit a snag pulling the next question. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const handleSubmitAnswer = (answer: ConciergeProfilerAnswer) => {
    void fetchNextTurn({ answer });
  };

  const header = (
    <div className="flex flex-col gap-2 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-800 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-indigo-900">
          Concierge is curating matches from what you already shared.
        </span>
        {turn ? (
          <span className="text-xs uppercase tracking-wide text-indigo-600">
            Confidence {Math.round(turn.confidence * 100)}%
          </span>
        ) : null}
      </div>
      <p>
        We remember everything in your intake. Expect only high-signal questions, then a mutually
        interested slate as soon as we&apos;re confident.
      </p>
    </div>
  );

  return (
    <section className="flex flex-col gap-4">
      {header}
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : null}
      {turn?.message ? (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-sm">
          {turn.message}
        </div>
      ) : null}
      {loading && (
        <div className="animate-pulse rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-3">
            <div className="h-4 w-2/3 rounded bg-slate-200" />
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="h-20 rounded-lg bg-slate-100" />
              <div className="h-20 rounded-lg bg-slate-100" />
              <div className="h-20 rounded-lg bg-slate-100" />
            </div>
          </div>
        </div>
      )}
      {!loading && turn?.question ? (
        <ConciergeQuestion question={turn.question} busy={loading} onSubmit={handleSubmitAnswer} />
      ) : null}
      {!loading && turn?.slate?.length ? (
        <ConciergeSlate cards={turn.slate} onSelect={(id) => console.log("Slate pick", id)} />
      ) : null}
      {!loading && !turn?.question && !turn?.slate ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-600 shadow-sm">
          We&apos;re ready when you are—share your intake details above to start the adaptive
          concierge flow.
        </div>
      ) : null}
    </section>
  );
}

function cryptoRandomId() {
  try {
    const array = new Uint32Array(4);
    window.crypto.getRandomValues(array);
    return Array.from(array)
      .map((value) => value.toString(16).padStart(8, "0"))
      .join("")
      .slice(0, 20);
  } catch {
    return Math.random().toString(36).slice(2);
  }
}
