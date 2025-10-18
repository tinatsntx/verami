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
  const hasSeedData = useMemo(() => {
    const base = formPayload as Record<string, unknown>;
    const seekingRaw = base["seeking"];
    const orientationRaw = base["orientation"];
    const preferences = base["preferences"] as Record<string, unknown> | undefined;
    const valuesRaw = preferences?.["values"];
    const interestsRaw = preferences?.["interests"];
    const lifestyle = base["lifestyle"] as Record<string, unknown> | undefined;
    const lifestyleSmokingRaw = lifestyle?.["smoking"];
    const lifestyleDrinkingRaw = lifestyle?.["drinking"];
    const dealbreakers = base["dealbreakers"] as Record<string, unknown> | undefined;
    const dealbreakerLifestyle = dealbreakers?.["lifestyle"] as Record<string, unknown> | undefined;
    const wantsKidsRaw = dealbreakerLifestyle?.["wantsKids"];
    const maxDistanceRaw = base["maxDistanceKm"];

    const seeking = Array.isArray(seekingRaw) ? (seekingRaw as unknown[]) : [];
    const orientation = Array.isArray(orientationRaw) ? (orientationRaw as unknown[]) : [];
    const values = Array.isArray(valuesRaw) ? (valuesRaw as unknown[]) : [];
    const interests = Array.isArray(interestsRaw) ? (interestsRaw as unknown[]) : [];
    const lifestyleSmoking = typeof lifestyleSmokingRaw === "string" ? (lifestyleSmokingRaw as string) : undefined;
    const lifestyleDrinking = typeof lifestyleDrinkingRaw === "string" ? (lifestyleDrinkingRaw as string) : undefined;
    const wantsKids = typeof wantsKidsRaw === "string" ? (wantsKidsRaw as string) : undefined;
    const maxDistance = typeof maxDistanceRaw === "number" ? (maxDistanceRaw as number) : undefined;

    return (
      seeking.length > 0 ||
      orientation.length > 0 ||
      Boolean(base["relationshipIntent"]) ||
      typeof maxDistance === "number" ||
      values.length > 0 ||
      interests.length > 0 ||
      typeof lifestyleSmoking === "string" ||
      typeof lifestyleDrinking === "string" ||
      typeof wantsKids === "string"
    );
  }, [formPayload]);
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
    if (!hasSeedData) {
      return;
    }
    if (previousFormSignature.current && previousFormSignature.current === formSignature) {
      return;
    }
    previousFormSignature.current = formSignature;
    setStateToken(null);
    void fetchNextTurn({ reset: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formSignature, hasSeedData]);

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
      {!loading && hasSeedData && !turn?.question && !turn?.slate ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-600 shadow-sm">
          We&apos;re ready when you are. Share your intake details above to start the adaptive
          concierge flow.
        </div>
      ) : null}
      {!loading && !hasSeedData ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-600 shadow-sm">
          Add your core preferences first (who you&apos;re seeking, smoking/kids dealbreakers, age
          range, etc.) and we&apos;ll immediately start asking the highest-impact follow ups.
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
