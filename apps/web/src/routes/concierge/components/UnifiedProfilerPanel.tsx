/**
 * Environment Variables:
 * - CONCIERGE_STATE_SECRET: Backend HMAC secret for profiler session tokens.
 * - CONCIERGE_DEBUG: Set to "1" for verbose profiler logging in supported clients.
 * - PROFILER_ENABLED: Set to "false" to disable the unified profiler experience.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { formatDistance } from "../../../utils/formatDistance";

import {
  advanceTurn,
  buildProfilerFormPayload,
  initTurn,
  type ConciergeProfilerAnswer,
  type ConciergeProfilerQuestion,
  type ConciergeProfilerSlateCard,
  type ConciergeProfilerTurn
} from "../../../api/conciergeProfiler";
import { HttpError } from "../../../api/http";
import type { IntakeDraft } from "../../../schemas/intake";
import { ConciergeQuestion } from "../../../components/concierge/ConciergeQuestion";
import { ConciergeSlate } from "../../../components/concierge/ConciergeSlate";
import { SensitivePrefsCard } from "./SensitivePrefsCard";
import { useIntakeWizard } from "../../../hooks/useIntakeWizard";

type TurnState = {
  message: string;
  question: ConciergeProfilerQuestion | null;
  slate: ConciergeProfilerSlateCard[] | null;
  meta: ConciergeProfilerTurn["meta"] | null;
  confidence: number;
};

type AnswerSummary = {
  id: string;
  question: string;
  detail: string;
  kind: ConciergeProfilerQuestion["kind"];
  raw: ConciergeProfilerAnswer;
};

type SlateSelectionSummary = {
  id: string;
  displayName: string;
  summary?: string;
  distanceKm?: number | null;
  distanceMi?: number | null;
  age?: number | null;
};

export type ProfilerCalibrationMemo = {
  ready: boolean;
  confidence: number;
  questionCount: number;
  summaryLines: string[];
  answers: AnswerSummary[];
  slateSelections: SlateSelectionSummary[];
  flowClosed: boolean;
  stopReason?: string | null;
  traitInsights?: string[];
  traits?: Record<string, { value: unknown; confidence: number }>;
  stealthAsked?: number;
};

type Props = {
  intakeDraft: IntakeDraft;
  snapshot?: Record<string, unknown> | null;
  onCalibrationUpdate?(memo: ProfilerCalibrationMemo | null): void;
  sensitiveConsent?: boolean;
};

type StoredProfilerState = {
  sessionId: string;
  seedSignature: string;
  stateToken: string;
  confidence: number;
  updatedAt: number;
};

const PROFILER_STATE_STORAGE_KEY = "duet:concierge-profiler:last-state";
const PROFILER_ENABLED_FLAG = resolveProfilerEnabledFlag();
const TERMINAL_STOP_REASONS = new Set<string>([
  "confidence_target_met",
  "low_information_gain",
  "question_limit_reached"
]);
const SENSITIVE_PREFS_UI_ENABLED =
  ((import.meta as any).env?.VITE_SENSITIVE_PREFS_UI_ENABLED ?? "0") === "1";
const TARGET = Number(import.meta.env.VITE_TARGET_CONFIDENCE ?? 0.82);
const MIN_STEALTH = Number(import.meta.env.VITE_MIN_STEALTH_QUESTIONS ?? 3);
const SCENARIO_IDS = new Set([
  "weekend_tempo",
  "first_meet_style",
  "comm_cadence",
  "conflict_style",
  "planning_preference",
  "stability_vs_excitement",
  "chronotype",
  "social_energy",
  "pet_friendly",
  "budget_comfort"
]);
function displayConfidence(meta?: ConciergeProfilerTurn["meta"] | null) {
  const raw = Number(meta?.confidence ?? 0);
  const asked = Array.isArray(meta?.askedQuestions) ? (meta.askedQuestions as string[]) : [];
  const stealthAsked =
    typeof meta?.stealthAsked === "number" ? meta.stealthAsked : asked.filter((id) => SCENARIO_IDS.has(id)).length;
  if (stealthAsked < MIN_STEALTH) {
    return Math.min(raw, TARGET - 0.01);
  }
  return raw;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveProfilerEnabledFlag(): boolean {
  const hasImportMetaEnv = typeof import.meta !== "undefined" && typeof import.meta.env !== "undefined";
  const importMetaEnv = hasImportMetaEnv ? (import.meta as ImportMeta).env : undefined;
  const raw =
    importMetaEnv?.["VITE_PROFILER_ENABLED"] ??
    importMetaEnv?.["PROFILER_ENABLED"] ??
    (typeof process !== "undefined" && typeof process.env !== "undefined"
      ? (process.env as Record<string, unknown>)["PROFILER_ENABLED"]
      : undefined);
  return normalizeEnvBoolean(raw);
}

function normalizeEnvBoolean(value: unknown): boolean {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (!normalized.length) return true;
    return !["false", "0", "off", "disabled"].includes(normalized);
  }
  return value == null ? true : Boolean(value);
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const results: string[] = [];
  for (const item of value) {
    if (typeof item === "string") {
      const trimmed = item.trim();
      if (trimmed.length) {
        results.push(trimmed);
      }
    }
  }
  return results;
}

function buildSnapshotSeed(snapshot?: Record<string, unknown> | null): Record<string, unknown> {
  if (!isRecord(snapshot)) {
    return {};
  }

  const valuesMap = isRecord(snapshot.valuesMap) ? (snapshot.valuesMap as Record<string, unknown>) : undefined;
  const identity = isRecord(snapshot.identity) ? (snapshot.identity as Record<string, unknown>) : undefined;

  const seeking = toStringArray(identity?.genderIdentities ?? valuesMap?.gender_identities);
  const orientation = toStringArray(identity?.sexualOrientations ?? valuesMap?.orientation);
  const relationshipIntent = typeof valuesMap?.intent === "string" ? (valuesMap.intent as string) : undefined;
  const maxDistanceKm = typeof valuesMap?.distance_km === "number" ? (valuesMap.distance_km as number) : undefined;

  const lifestyleMap = isRecord(valuesMap?.lifestyle)
    ? (valuesMap?.lifestyle as Record<string, unknown>)
    : undefined;
  const lifestyleSmoking = typeof lifestyleMap?.smoking === "string" ? (lifestyleMap.smoking as string) : undefined;
  const lifestyleDrinking = typeof lifestyleMap?.drinking === "string" ? (lifestyleMap.drinking as string) : undefined;

  const familyMap = isRecord(valuesMap?.family) ? (valuesMap?.family as Record<string, unknown>) : undefined;
  const wantsKids = typeof familyMap?.wants_kids === "string" ? (familyMap.wants_kids as string) : undefined;

  const values = toStringArray(valuesMap?.values);
  const interests = toStringArray(valuesMap?.interests);
  const availability = toStringArray(valuesMap?.availability);

  const seed: Record<string, unknown> = {};
  if (seeking.length) seed.seeking = seeking;
  if (orientation.length) seed.orientation = orientation;
  if (relationshipIntent) seed.relationshipIntent = relationshipIntent;
  if (typeof maxDistanceKm === "number") seed.maxDistanceKm = maxDistanceKm;

  const lifestyleSeed: Record<string, string> = {};
  if (lifestyleSmoking) lifestyleSeed.smoking = lifestyleSmoking;
  if (lifestyleDrinking) lifestyleSeed.drinking = lifestyleDrinking;
  if (Object.keys(lifestyleSeed).length) seed.lifestyle = lifestyleSeed;

  const dealbreakerLifestyle: Record<string, string> = {};
  if (lifestyleSmoking) dealbreakerLifestyle.smoking = lifestyleSmoking;
  if (wantsKids) dealbreakerLifestyle.wantsKids = wantsKids;
  if (Object.keys(dealbreakerLifestyle).length) {
    seed.dealbreakers = { lifestyle: dealbreakerLifestyle };
  }

  const preferencesSeed: Record<string, unknown> = {};
  if (values.length) preferencesSeed.values = values;
  if (interests.length) preferencesSeed.interests = interests;
  if (Object.keys(preferencesSeed).length) seed.preferences = preferencesSeed;

  if (availability.length) {
    seed.availability = availability;
  }

  return seed;
}

function hasCoreSeed(payload: Record<string, unknown>): boolean {
  if (toStringArray(payload.seeking).length) return true;
  if (toStringArray(payload.orientation).length) return true;

  if (typeof payload.relationshipIntent === "string" && payload.relationshipIntent.trim().length) {
    return true;
  }

  if (typeof payload.maxDistanceKm === "number") {
    return true;
  }

  const lifestyle = isRecord(payload.lifestyle) ? (payload.lifestyle as Record<string, unknown>) : undefined;
  if (typeof lifestyle?.smoking === "string" || typeof lifestyle?.drinking === "string") {
    return true;
  }

  const dealbreakers = isRecord(payload.dealbreakers) ? (payload.dealbreakers as Record<string, unknown>) : undefined;
  const dealbreakerLifestyle = isRecord(dealbreakers?.lifestyle)
    ? (dealbreakers?.lifestyle as Record<string, unknown>)
    : undefined;
  if (typeof dealbreakerLifestyle?.smoking === "string" || typeof dealbreakerLifestyle?.wantsKids === "string") {
    return true;
  }

  const preferences = isRecord(payload.preferences) ? (payload.preferences as Record<string, unknown>) : undefined;
  if (toStringArray(preferences?.values).length || toStringArray(preferences?.interests).length) {
    return true;
  }

  return false;
}

function mergeSeeds(base: Record<string, unknown>, override: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(override)]);

  for (const key of keys) {
    const baseValue = base[key];
    const overrideValue = override[key];

    if (Array.isArray(overrideValue)) {
      if (overrideValue.length) {
        result[key] = overrideValue;
      } else if (Array.isArray(baseValue) && (baseValue as unknown[]).length) {
        result[key] = baseValue;
      }
      continue;
    }

    if (isRecord(overrideValue)) {
      const mergedChild = mergeSeeds(
        isRecord(baseValue) ? (baseValue as Record<string, unknown>) : {},
        overrideValue
      );
      if (Object.keys(mergedChild).length) {
        result[key] = mergedChild;
      } else if (isRecord(baseValue) && Object.keys(baseValue as Record<string, unknown>).length) {
        result[key] = baseValue;
      }
      continue;
    }

    if (typeof overrideValue === "string") {
      if (overrideValue.trim().length) {
        result[key] = overrideValue;
        continue;
      }
    } else if (typeof overrideValue === "number") {
      if (!Number.isNaN(overrideValue)) {
        result[key] = overrideValue;
        continue;
      }
    } else if (typeof overrideValue === "boolean") {
      result[key] = overrideValue;
      continue;
    }

    if (overrideValue !== undefined && overrideValue !== null) {
      result[key] = overrideValue;
      continue;
    }

    if (Array.isArray(baseValue) && (baseValue as unknown[]).length) {
      result[key] = baseValue;
    } else if (isRecord(baseValue) && Object.keys(baseValue as Record<string, unknown>).length) {
      result[key] = baseValue;
    } else if (typeof baseValue === "string" && baseValue.trim().length) {
      result[key] = baseValue;
    } else if (typeof baseValue === "number" && !Number.isNaN(baseValue)) {
      result[key] = baseValue;
    }
  }

  return result;
}

export function UnifiedProfilerPanel({
  intakeDraft,
  snapshot,
  onCalibrationUpdate,
  sensitiveConsent = false
}: Props) {
  const [stateToken, setStateToken] = useState<string | null>(null);
  const [turn, setTurn] = useState<TurnState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rawConfidence, setRawConfidence] = useState(0);
  const confidencePeakRef = useRef(0);
  const [sensitiveConsentChoice, setSensitiveConsentChoice] = useState(() => {
    if (typeof window === "undefined") {
      return sensitiveConsent ? "true" : "";
    }
    return window.sessionStorage.getItem("sensitiveConsent") ?? (sensitiveConsent ? "true" : "");
  });
  const [pendingSlatePick, setPendingSlatePick] = useState<string | null>(null);
  const [flowComplete, setFlowComplete] = useState(false);
  const [answerLog, setAnswerLog] = useState<Map<string, AnswerSummary>>(new Map());
  const [answeredQuestions, setAnsweredQuestions] = useState<string[]>([]);
  const [slateSelections, setSlateSelections] = useState<SlateSelectionSummary[]>([]);
  const seenQuestionIdsRef = useRef<Set<string>>(new Set());
  const autoSkippedQuestionIdsRef = useRef<Set<string>>(new Set());
  const autoSubmitRef = useRef(false);
  const navigate = useNavigate();
  const { submitDraft } = useIntakeWizard();
  const traitInsights = useMemo(() => {
    const raw = turn?.meta?.traitInsights;
    if (!Array.isArray(raw)) return [] as string[];
    return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  }, [turn?.meta?.traitInsights]);
  const primaryInsight: string | undefined = traitInsights[0];

  const formPayload = useMemo(() => buildProfilerFormPayload(intakeDraft), [intakeDraft]);
  const snapshotSeed = useMemo(() => buildSnapshotSeed(snapshot ?? null), [snapshot]);
  const activeSeed = useMemo(() => mergeSeeds(snapshotSeed, formPayload), [snapshotSeed, formPayload]);
  const hasSnapshotSeed = useMemo(() => hasCoreSeed(snapshotSeed), [snapshotSeed]);
  const hasSeedData = useMemo(() => hasCoreSeed(activeSeed) || hasSnapshotSeed, [activeSeed, hasSnapshotSeed]);
  const seedSignature = useMemo(() => JSON.stringify(activeSeed), [activeSeed]);
  const previousSeedSignature = useRef<string | null>(null);
  useEffect(() => {
    if (sensitiveConsent && sensitiveConsentChoice !== "true") {
      setSensitiveConsentChoice("true");
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem("sensitiveConsent", "true");
      }
    }
  }, [sensitiveConsent, sensitiveConsentChoice]);

  const effectiveSensitiveConsent = sensitiveConsentChoice === "true";
  const turnMeta = useMemo(() => ({ sensitiveConsent: effectiveSensitiveConsent }), [effectiveSensitiveConsent]);
  const handleSensitiveConsent = (ok: boolean) => {
    const value = ok ? "true" : "false";
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem("sensitiveConsent", value);
    }
    setSensitiveConsentChoice(value);
  };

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

  const markQuestionComplete = (questionId: string) => {
    seenQuestionIdsRef.current.add(questionId);
    setAnsweredQuestions((prev) => (prev.includes(questionId) ? prev : [...prev, questionId]));
  };

  useEffect(() => {
    if (!hasSeedData || !PROFILER_ENABLED_FLAG) {
      setError(null);
      setTurn(null);
      setStateToken(null);
      confidencePeakRef.current = 0;
      setRawConfidence(0);
      setFlowComplete(false);
      setAnswerLog(new Map());
      setAnsweredQuestions([]);
      setSlateSelections([]);
      seenQuestionIdsRef.current = new Set();
      autoSkippedQuestionIdsRef.current = new Set();
      onCalibrationUpdate?.(null);
      clearStoredProfilerState();
      previousSeedSignature.current = null;
      return;
    }
    if (previousSeedSignature.current && previousSeedSignature.current === seedSignature) {
      return;
    }
    previousSeedSignature.current = seedSignature;
    setError(null);
    setTurn(null);
  confidencePeakRef.current = 0;
  setRawConfidence(0);
  setFlowComplete(false);
  setAnswerLog(new Map());
  setAnsweredQuestions([]);
  setSlateSelections([]);
  seenQuestionIdsRef.current = new Set();
  autoSkippedQuestionIdsRef.current = new Set();
  onCalibrationUpdate?.(null);

    const restored = loadStoredProfilerState(sessionId, seedSignature);
    if (restored) {
      setStateToken(restored.stateToken);
      confidencePeakRef.current = restored.confidence ?? 0;
      setRawConfidence(restored.confidence ?? 0);
      void fetchNextTurn({ useToken: restored.stateToken });
      return;
    }

    setStateToken(null);
    clearStoredProfilerState();
    void fetchNextTurn({ reset: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedSignature, hasSeedData, sessionId, onCalibrationUpdate]);

  async function fetchNextTurn(options?: {
    answer?: ConciergeProfilerAnswer;
    reset?: boolean;
    useToken?: string | null;
    slatePick?: string;
    skipQuestionId?: string;
  }) {
    setLoading(true);
    setError(null);
    setFlowComplete(false);
    try {
      const tokenHint = options?.reset ? null : options?.useToken ?? stateToken ?? null;
      const shouldReset = options?.reset || !tokenHint;

      const response = shouldReset
        ? await initTurn(sessionId, activeSeed, turnMeta)
        : await advanceTurn({
            sessionId,
            stateToken: tokenHint ?? undefined,
            answer: options?.answer,
            slatePick: options?.slatePick,
            skipQuestionId: options?.skipQuestionId,
            meta: turnMeta
          });

      const token = response.stateToken ?? null;
      const responseConfidence = response.meta?.confidence ?? 0;
      const nextConfidence = Math.max(confidencePeakRef.current, responseConfidence);
      confidencePeakRef.current = nextConfidence;
      setRawConfidence(nextConfidence);
      const nextTurn: TurnState = {
        message: response.message,
        question: response.question ?? null,
        slate: response.slate ?? null,
        meta: response.meta ?? null,
        confidence: responseConfidence
      };
      setTurn(nextTurn);
      const stopReason = response.meta?.stopReason as string | undefined;
      const flowClosedFromMeta = response.meta?.flowClosed === true;
      const forcedFlowClosed = stopReason ? TERMINAL_STOP_REASONS.has(stopReason) : false;
      const derivedFlowClosed = flowClosedFromMeta || forcedFlowClosed || stopReason === "no_candidates";

      if (derivedFlowClosed) {
        nextTurn.meta = {
          ...(nextTurn.meta ?? {}),
          flowClosed: true,
          stopReason
        };
      }

      setFlowComplete(derivedFlowClosed);

      if (nextTurn.question) {
        safeAnalytics("profiler_view", {
          questionId: nextTurn.question.id,
          kind: nextTurn.question.kind,
          optional: Boolean(nextTurn.question.optional) && !nextTurn.question.dealbreaker,
          confidence: responseConfidence
        });
      }
      if (nextTurn.slate?.length) {
        safeAnalytics("profiler_slate_view", {
          size: nextTurn.slate.length,
          confidence: responseConfidence
        });
      }

      if (derivedFlowClosed) {
        setStateToken(null);
        clearStoredProfilerState();
      } else {
        setStateToken(token);
        if (token) {
          saveStoredProfilerState({
            sessionId,
            seedSignature,
            stateToken: token,
            confidence: nextConfidence
          });
        } else {
          clearStoredProfilerState();
        }
      }
    } catch (err) {
      if (err instanceof Error) {
        console.error("concierge profiler turn error:", err);
      }
      if (err instanceof HttpError) {
        let payload: unknown = null;
        try {
          payload = await err.response.clone().json();
          console.error("concierge profiler error payload", payload);
        } catch {
          // ignore
        }
        let message = `Profiler request failed (${err.response.status}). Please try again.`;
        if (payload && typeof payload === "object") {
          const data = payload as Record<string, unknown>;
          if (typeof data.error === "string") {
            message += ` Error: ${data.error}`;
          }
          if (data.details) {
            message += ` Details: ${JSON.stringify(data.details)}`;
          }
        }
        setError(message);
      } else {
        setError("We hit a snag pulling the next question. Please try again.");
      }
    } finally {
      setLoading(false);
      if (options?.slatePick) {
        setPendingSlatePick(null);
      }
    }
  }

  const describeAnswer = (question: ConciergeProfilerQuestion, answer: ConciergeProfilerAnswer): string => {
    if (question.kind === "single" && answer.kind === "single") {
      return answer.choice.trim();
    }
    if (question.kind === "bestworst" && answer.kind === "bestworst") {
      const most = answer.most.trim();
      const least = answer.least.trim();
      if (!most && !least) return "";
      return `Most like: ${most || "(skipped)"}; least like: ${least || "(skipped)"}`;
    }
    if (question.kind === "triad" && answer.kind === "triad") {
      const index = answer.choice === "A" ? 0 : answer.choice === "B" ? 1 : 2;
      const card = question.cards?.[index];
      const label = card?.displayName?.trim() || `Option ${answer.choice}`;
      return `Chose ${label}`;
    }
    return "";
  };

  const recordAnswer = (question: ConciergeProfilerQuestion, answer: ConciergeProfilerAnswer) => {
    const detail = describeAnswer(question, answer).trim();
    if (!detail) return;
    setAnswerLog((prev) => {
      const next = new Map(prev);
      next.set(question.id, {
        id: question.id,
        question: question.text,
        detail,
        kind: question.kind,
        raw: answer
      });
      while (next.size > 10) {
        const firstKey = next.keys().next().value as string | undefined;
        if (!firstKey) break;
        next.delete(firstKey);
      }
      return next;
    });
    markQuestionComplete(question.id);
  };

  const handleSubmitAnswer = (answer: ConciergeProfilerAnswer) => {
    if (turn?.question) {
      recordAnswer(turn.question, answer);
      const selection =
        answer.kind === "single"
          ? { choice: answer.choice }
          : answer.kind === "triad"
          ? { choice: answer.choice }
          : { most: answer.most, least: answer.least };
      safeAnalytics("profiler_answer", {
        action: "answer",
        questionId: turn.question.id,
        kind: turn.question.kind,
        selection,
        confidence: turn.meta?.confidence ?? null
      });
    }
    void fetchNextTurn({ answer });
  };

  const handleSkipQuestion = (question: ConciergeProfilerQuestion, reason: "user" | "duplicate" = "user") => {
    markQuestionComplete(question.id);
    if (reason === "user") {
      setAnswerLog((prev) => {
        const next = new Map(prev);
        next.set(question.id, {
          id: question.id,
          question: question.text,
          detail: "Skipped optional",
          kind: question.kind,
          raw: { id: question.id, kind: question.kind } as ConciergeProfilerAnswer
        });
        while (next.size > 10) {
          const firstKey = next.keys().next().value as string | undefined;
          if (!firstKey) break;
          next.delete(firstKey);
        }
        return next;
      });
    }
    if (reason === "duplicate") {
      autoSkippedQuestionIdsRef.current.add(question.id);
    }
    safeAnalytics("profiler_answer", {
      action: reason === "duplicate" ? "auto_skip_duplicate" : "skip_optional",
      questionId: question.id,
      kind: question.kind,
      confidence: turn?.meta?.confidence ?? null
    });
    void fetchNextTurn({ skipQuestionId: question.id });
  };

  const handleSelectSlate = (cardId: string) => {
    if (!cardId) return;
    const card = turn?.slate?.find((entry) => entry.id === cardId);
    if (card) {
      setSlateSelections((prev) => {
        const filtered = prev.filter((entry) => entry.id !== card.id);
        const distanceKm =
          typeof card.extras?.distanceKm === "number" ? (card.extras.distanceKm as number) : undefined;
        const distanceMi =
          typeof card.extras?.distanceMiles === "number"
            ? (card.extras.distanceMiles as number)
            : distanceKm != null
            ? Math.max(1, Math.round(distanceKm * 0.621371))
            : undefined;
        const nextEntry: SlateSelectionSummary = {
          id: card.id,
          displayName: card.displayName,
          summary: card.summary,
          distanceKm,
          distanceMi,
          age: typeof card.age === "number" ? card.age : null
        };
        const next = [...filtered, nextEntry];
        return next.slice(-5);
      });
    }
    setPendingSlatePick(cardId);
    safeAnalytics("profiler_answer", {
      action: "slate_pick",
      slateSize: turn?.slate?.length ?? 0,
      cardId
    });
    void fetchNextTurn({ slatePick: cardId });
  };

  useEffect(() => {
    if (!PROFILER_ENABLED_FLAG) {
      return;
    }
    const currentQuestion = turn?.question;
    if (!currentQuestion || loading) {
      return;
    }
    if (!seenQuestionIdsRef.current.has(currentQuestion.id)) {
      return;
    }
    if (autoSkippedQuestionIdsRef.current.has(currentQuestion.id)) {
      return;
    }
    handleSkipQuestion(currentQuestion, "duplicate");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn?.question?.id, loading]);

  useEffect(() => {
    if (!PROFILER_ENABLED_FLAG) {
      if (onCalibrationUpdate) {
        onCalibrationUpdate(null);
      }
      return;
    }
    if (!onCalibrationUpdate) return;
    const answers = Array.from(answerLog.values()).map((entry) => ({ ...entry }));
    const slateSnapshot = slateSelections.map((entry) => ({ ...entry }));
    const questionCount = answeredQuestions.length || answers.length;
    const confidenceLine = Math.round(safeConfidence * 100);
    const rawStopReason = turn?.meta?.stopReason;
    const calibrationStopReason = typeof rawStopReason === "string" ? rawStopReason : null;
    const calibrationTraits =
      (turn?.meta?.traits as Record<string, { value: unknown; confidence: number }> | undefined) ?? undefined;
    const calibrationFlowClosed = turn?.meta?.flowClosed === true;

    if (!answers.length && !slateSnapshot.length) {
      if (flowComplete) {
        const lines: string[] = [];
        if (confidenceLine) {
          const noun = questionCount === 1 ? "question" : "questions";
          lines.push(`Calibration confidence ~= ${confidenceLine}% after ${questionCount} ${noun}.`);
        }
        if (primaryInsight) {
          lines.push(`Why this matters: ${primaryInsight}`);
        }
        onCalibrationUpdate({
          ready: stealthAsked >= MIN_STEALTH,
          confidence: safeConfidence,
          questionCount,
          summaryLines: lines,
          answers,
          slateSelections: slateSnapshot,
          flowClosed: true,
          stopReason: calibrationStopReason,
          traitInsights,
          traits: calibrationTraits,
          stealthAsked
        });
      } else {
        onCalibrationUpdate(null);
      }
      return;
    }

    const lines: string[] = answers.map((entry) => {
      const prompt = entry.question.replace(/\s+/g, " ").trim();
      return `${prompt} -> ${entry.detail}`;
    });

    if (slateSnapshot.length) {
      const picks = slateSnapshot
        .map((entry) => {
          const attributes: string[] = [];
          if (typeof entry.age === "number") {
            attributes.push(`${entry.age}`);
          }
          if (typeof entry.distanceKm === "number") {
            attributes.push(`${formatDistance(entry.distanceKm)} away`);
          }
          const attributeText = attributes.length ? ` (${attributes.join(", ")})` : "";
          const summary = entry.summary ? ` - ${entry.summary}` : "";
          return `${entry.displayName}${attributeText}${summary}`;
        })
        .join(", ");
      lines.push(`Slate picks: ${picks}`);
    }

    if (confidenceLine) {
      lines.push(
        `Calibration confidence ~= ${confidenceLine}% after ${questionCount || answers.length} question${
          (questionCount || answers.length) === 1 ? "" : "s"
        }.`
      );
    }

    onCalibrationUpdate({
      ready: flowComplete && stealthAsked >= MIN_STEALTH,
      confidence: safeConfidence,
      questionCount,
      summaryLines: lines,
      answers,
      slateSelections: slateSnapshot,
      flowClosed: flowComplete || calibrationFlowClosed,
      stopReason: calibrationStopReason,
      traitInsights,
      traits: calibrationTraits,
      stealthAsked
    });
  }, [
    answerLog,
    slateSelections,
    flowComplete,
    safeConfidence,
    answeredQuestions,
    onCalibrationUpdate,
    traitInsights,
    primaryInsight,
    turn?.meta?.flowClosed,
    turn?.meta?.stopReason,
    turn?.meta?.traits
  ]);

  const askedList: string[] = Array.isArray(turn?.meta?.askedQuestions)
    ? (turn.meta?.askedQuestions as string[])
    : answeredQuestions;
  const stealthAsked =
    typeof turn?.meta?.stealthAsked === "number"
      ? turn.meta?.stealthAsked ?? 0
      : askedList.filter((id) => SCENARIO_IDS.has(id)).length;
  const safeConfidence = displayConfidence(
    turn?.meta ??
      ({
        confidence: rawConfidence,
        askedQuestions: askedList,
        stealthAsked
      } as ConciergeProfilerTurn["meta"])
  );
  const confidencePercent = Math.round(safeConfidence * 100);
  const askedQuestionsCount = askedList.length;
  const zeroQuestionFlowClosed = flowComplete && askedQuestionsCount === 0;

  const scenarioRemaining = Math.max(0, MIN_STEALTH - stealthAsked);
  const bannerTitle = "Concierge is curating matches from what you already shared.";
  const bannerBody =
    stealthAsked < MIN_STEALTH
      ? `We used your intake (distance, smoking, intent). We'll ask ${scenarioRemaining} quick scenario${
          scenarioRemaining === 1 ? "" : "s"
        } to personalize your first slates.`
      : "We used your intake and a few quick scenarios. Ready to propose matches.";

  const header = (
    <div className="flex flex-col gap-2 rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-800 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-indigo-900">{bannerTitle}</span>
        {turn ? (
          <span className="text-xs uppercase tracking-wide text-indigo-600">
            Confidence {confidencePercent}%
          </span>
        ) : null}
      </div>
      <p>{bannerBody}</p>
      {zeroQuestionFlowClosed ? (
        <p className="text-indigo-700">
          We used your intake (distance, smoking, intent). We&apos;ll tap just one quick clarifier to personalize your first slates.
        </p>
      ) : null}
    </div>
  );

  const topSlateScorePercent = useMemo(() => {
    if (!turn?.slate?.length) return 0;
    const topScore = turn.slate.reduce((max, entry) => (typeof entry.score === "number" && entry.score > max ? entry.score : max), 0);
    return Math.round(Math.max(0, Math.min(1, topScore)) * 100);
  }, [turn?.slate]);

  const currentStopReason = turn?.meta?.stopReason as string | undefined;
  const isTerminalStop = currentStopReason ? TERMINAL_STOP_REASONS.has(currentStopReason) : false;
  const rawInfoGain = turn?.meta?.infoGain as unknown;
  const infoGain = typeof rawInfoGain === "number" ? rawInfoGain : null;
  const showQuestion = Boolean(turn?.question) && !flowComplete && !isTerminalStop;
  const activeQuestion = showQuestion ? turn?.question ?? null : null;

  const finalStopReasonMessage = useMemo(() => {
    if (!flowComplete || !currentStopReason) return null;
    switch (currentStopReason) {
      case "confidence_target_met":
        return "We have everything we need. Head to Review & Consent to lock it in, then use concierge chat to coordinate intros.";
      case "confidence_target_met_low_slate":
        return `Confidence is locked, but the best intro is hovering around ${topSlateScorePercent}% reciprocity. Pick the closest match or loosen filters before you submit.`;
      case "low_information_gain":
        return "Further questions won't materially change the slate. Choose the match that feels best or adjust preferences for a new pass.";
      case "question_limit_reached":
        return "That's the full calibration set. Review the slate and submit when you're ready.";
      case "no_candidates":
        return "We couldn't surface strong matches within your current filters. Try widening distance or relaxing deal-breakers, then submit to hand off to concierge.";
      default:
        return "Confidence is steady. Review the slate and submit when you're ready.";
    }
  }, [flowComplete, topSlateScorePercent, currentStopReason]);


  useEffect(() => {
    if (!flowComplete || !isTerminalStop) {
      autoSubmitRef.current = false;
      return;
    }
    const nextAction = turn?.meta?.nextAction;
    if (nextAction === "submit" && !autoSubmitRef.current) {
      autoSubmitRef.current = true;
      navigate("/intake/review");
      void submitDraft().catch((err) => {
        console.warn("auto submit intake failed", err);
        autoSubmitRef.current = false;
      });
    }
  }, [flowComplete, isTerminalStop, navigate, submitDraft, turn?.meta?.nextAction]);

  const handleChatCta = () => {
    const anchor = document.getElementById("concierge-chat-root");
    if (anchor) {
      anchor.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  if (!PROFILER_ENABLED_FLAG) {
    return (
      <section className="flex flex-col gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-sm text-slate-600 shadow-sm">
          The adaptive profiler is taking a quick breather. We&apos;ll keep refining introductions manually and let you know when the guided flow returns.
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4">
      {header}
      {SENSITIVE_PREFS_UI_ENABLED && !sensitiveConsentChoice ? (
        <SensitivePrefsCard consented={false} onConsent={handleSensitiveConsent} />
      ) : null}
      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : null}
      {turn?.message ? (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Reflection</span>
          <p className="mt-1 text-sm text-slate-700">{turn.message}</p>
        </div>
      ) : null}
      {finalStopReasonMessage && isTerminalStop ? (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-4 text-sm text-indigo-700 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-indigo-500">Ready to intro</span>
          <p className="mt-2 text-sm text-indigo-800">{finalStopReasonMessage}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="inline-flex items-center justify-center rounded-md border border-indigo-400 px-3 py-2 text-sm font-medium text-indigo-700 transition hover:bg-indigo-100"
              onClick={() => navigate("/intake/preferences")}
            >
              Adjust filters
            </button>
            <button
              type="button"
              className="inline-flex items-center justify-center rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
              onClick={handleChatCta}
            >
              Chat with AI Matchmaker
            </button>
          </div>
        </div>
      ) : null}
      {finalStopReasonMessage && !isTerminalStop ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-4 text-sm text-slate-700 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Profiler update</span>
          <p className="mt-2 text-sm text-slate-700">{finalStopReasonMessage}</p>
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
      {!loading && activeQuestion ? (
        <ConciergeQuestion
          insight={primaryInsight}
          infoGain={infoGain ?? undefined}
          question={activeQuestion}
          busy={loading}
          onSubmit={handleSubmitAnswer}
          onSkip={(question) => handleSkipQuestion(question, "user")}
        />
      ) : null}
      {!loading && turn?.slate?.length ? (
        <ConciergeSlate
          insight={primaryInsight}
          cards={turn.slate}
          pendingId={pendingSlatePick}
          disabled={Boolean(pendingSlatePick)}
          onSelect={handleSelectSlate}
        />
      ) : null}
      {!loading && hasSeedData && !turn?.question && !turn?.slate && flowComplete ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-6 text-sm text-emerald-700 shadow-sm">
          All set - we've logged the high-signal preferences we need. Confidence is at {confidencePercent}%.
          Next step: use the concierge chat below to coordinate intros or share extra context.
        </div>
      ) : null}
      {!loading && hasSeedData && !turn?.question && !turn?.slate && !flowComplete ? (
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

function safeAnalytics(event: string, payload: Record<string, unknown>) {
  if (typeof console !== "undefined" && typeof console.info === "function") {
    console.info(event, payload);
  }
}

function loadStoredProfilerState(sessionId: string, seedSignature: string): StoredProfilerState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PROFILER_STATE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredProfilerState;
    if (
      parsed.sessionId !== sessionId ||
      parsed.seedSignature !== seedSignature ||
      typeof parsed.stateToken !== "string" ||
      !parsed.stateToken.length
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function saveStoredProfilerState(state: {
  sessionId: string;
  seedSignature: string;
  stateToken: string;
  confidence: number;
}) {
  if (typeof window === "undefined") return;
  const payload: StoredProfilerState = {
    sessionId: state.sessionId,
    seedSignature: state.seedSignature,
    stateToken: state.stateToken,
    confidence: state.confidence,
    updatedAt: Date.now()
  };
  try {
    window.sessionStorage.setItem(PROFILER_STATE_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
}

function clearStoredProfilerState() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(PROFILER_STATE_STORAGE_KEY);
  } catch {
    // ignore
  }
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

















