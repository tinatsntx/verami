import { stripPII } from "./pii";
import { inferFromEvidence } from "./rules";

type Primitive = string | number | boolean | null | undefined;

export interface Trait {
  value: string | number | boolean;
  confidence: number;
}

export interface InferResult {
  traits: Record<string, Trait>;
  insights: string[];
}

export interface TraitInference extends InferResult {
  summary?: string;
}

export interface TraitEvidence {
  intake?: Record<string, any>;
  freeText?: string[];
  calibration?: Record<string, any>;
  conciergeMessageIds?: string[];
}

export function inferTraits(evidence: TraitEvidence, opts?: { useLLM?: boolean }): TraitInference {
  const shouldInvokeLLM = Boolean(
    opts?.useLLM ?? (typeof process !== "undefined" && process.env.TRAIT_ENGINE_USE_LLM === "1")
  );

  // Deterministic implementation ignores LLM pathways by design.
  if (shouldInvokeLLM && typeof console !== "undefined" && typeof console.warn === "function") {
    console.warn("[trait-engine] LLM mode requested but not available; continuing with rule-based inference.");
  }

  const sanitized = sanitizeEvidence(evidence);
  const result = inferFromEvidence(sanitized);
  const summary = buildSummary(result.insights);

  return {
    traits: result.traits,
    insights: result.insights.slice(0, 3),
    summary,
  };
}

type SanitizedEvidence = {
  intake: Record<string, any>;
  calibration: Record<string, any>;
  freeText: string[];
  conciergeMessageIds: string[];
};

function sanitizeEvidence(evidence: TraitEvidence): SanitizedEvidence {
  return {
    intake: sanitizeRecord(evidence.intake ?? {}),
    calibration: sanitizeRecord(evidence.calibration ?? {}),
    freeText: Array.isArray(evidence.freeText)
      ? evidence.freeText.map((text) => stripPII(String(text))).filter((text) => text.length > 0)
      : [],
    conciergeMessageIds: Array.isArray(evidence.conciergeMessageIds)
      ? evidence.conciergeMessageIds.filter((id) => typeof id === "string")
      : [],
  };
}

function sanitizeRecord<T extends Record<string, any>>(record: T): T {
  const output: Record<string, any> = {};
  Object.entries(record ?? {}).forEach(([key, value]) => {
    const safeValue = sanitizeValue(value);
    if (safeValue !== undefined) {
      output[key] = safeValue;
    }
  });
  return output as T;
}

function sanitizeValue(value: unknown): unknown {
  if (value == null) {
    return value;
  }
  if (typeof value === "string") {
    return stripPII(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeValue(item))
      .filter((item) => item !== undefined && item !== null) as Primitive[];
  }
  if (typeof value === "object") {
    return sanitizeRecord(value as Record<string, unknown>);
  }
  return undefined;
}

function buildSummary(insights: string[]): string | undefined {
  if (!Array.isArray(insights) || insights.length === 0) {
    return undefined;
  }
  const joined = insights.join("; ");
  if (joined.length <= 160) {
    return joined;
  }
  return `${joined.slice(0, 157)}...`;
}
