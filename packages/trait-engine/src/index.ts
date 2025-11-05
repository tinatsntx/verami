import { stripPII } from "./pii";
import { inferFromEvidence } from "./rules";
import {
  socialDesirabilityScore,
  dampenConfidence,
  vignetteOffset
} from "./bias";
import { applySensitiveFromIntake } from "./sensitive";

type Primitive = string | number | boolean | null | undefined;

export interface Trait {
  value:
    | string
    | number
    | boolean
    | string[]
    | number[]
    | boolean[]
    | Record<string, unknown>
    | null;
  confidence: number;
}

export interface InferResult {
  traits: Record<string, Trait>;
  insights: string[];
}

export interface TraitInference extends InferResult {
  summary?: string;
  meta?: {
    sdsScore?: number;
    anchoring?: { used: boolean };
    sensitive?: { consent: boolean };
  };
}

export interface TraitEvidence {
  intake?: Record<string, any>;
  freeText?: string[];
  calibration?: Record<string, any>;
  conciergeMessageIds?: string[];
  sdsAnswers?: Record<string, number>;
  anchors?: Record<string, string[] | { order?: string[] }>;
}

export function inferTraits(
  evidence: TraitEvidence,
  opts?: { useLLM?: boolean; sensitiveConsent?: boolean }
): TraitInference {
  const shouldInvokeLLM = Boolean(
    opts?.useLLM ?? (typeof process !== "undefined" && process.env.TRAIT_ENGINE_USE_LLM === "1")
  );

  // Deterministic implementation ignores LLM pathways by design.
  if (shouldInvokeLLM && typeof console !== "undefined" && typeof console.warn === "function") {
    console.warn("[trait-engine] LLM mode requested but not available; continuing with rule-based inference.");
  }

  const sanitized = sanitizeEvidence(evidence);
  const result = inferFromEvidence(sanitized);

  let traits = result.traits;
  const sds = socialDesirabilityScore(sanitized.sdsAnswers);
  traits = dampenConfidence(traits, sds);

  const { traits: anchoredTraits, usedAnchors } = applyAnchors(traits, sanitized.anchors);
  traits = anchoredTraits;

  const strictOptIn = (process.env.SENSITIVE_PREFS_STRICT_OPTIN ?? "1") === "1";
  const devImplicit = (process.env.SENSITIVE_PREFS_DEV_ALLOW_IMPLICIT ?? "0") === "1";
  const explicitConsent = Boolean(opts?.sensitiveConsent);
  const consentSource = strictOptIn ? explicitConsent : explicitConsent || devImplicit;
  const sensitiveConsent = consentSource && (process.env.SENSITIVE_PREFS_ENABLED ?? "0") === "1";
  traits = applySensitiveFromIntake(traits, sanitized.intake, sensitiveConsent);

  const summary = buildSummary(result.insights);

  return {
    traits,
    insights: result.insights.slice(0, 3),
    summary,
    meta: {
      sdsScore: sds.score,
      anchoring: { used: usedAnchors },
      sensitive: { consent: sensitiveConsent }
    }
  };
}

type SanitizedEvidence = {
  intake: Record<string, any>;
  calibration: Record<string, any>;
  freeText: string[];
  conciergeMessageIds: string[];
  sdsAnswers: Record<string, number>;
  anchors: Record<string, string[]>;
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
    sdsAnswers: sanitizeNumericRecord(evidence.sdsAnswers ?? {}),
    anchors: sanitizeAnchors(evidence.anchors ?? {})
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

function sanitizeNumericRecord(record: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  Object.entries(record ?? {}).forEach(([key, value]) => {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) {
      out[key] = numeric;
    }
  });
  return out;
}

function sanitizeAnchors(
  anchors: Record<string, string[] | { order?: string[] }>
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  Object.entries(anchors ?? {}).forEach(([key, value]) => {
    const order =
      Array.isArray(value) ? value : Array.isArray((value as { order?: string[] }).order) ? (value as { order?: string[] }).order! : null;
    if (order && order.length) {
      out[key] = order.map((entry) => String(entry));
    }
  });
  return out;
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

const VIGNETTE_CANONICAL: Record<string, string[]> = {
  tempo: ["outdoors", "friends", "home"],
  date_style: ["walk_coffee", "activity", "dinner"]
};

function applyAnchors(
  traits: Record<string, Trait>,
  anchors: Record<string, string[]>
): { traits: Record<string, Trait>; usedAnchors: boolean } {
  let used = false;
  let working = traits;
  Object.entries(anchors).forEach(([traitKey, order]) => {
    const canonical = VIGNETTE_CANONICAL[traitKey];
    if (!canonical || !Array.isArray(order) || !working[traitKey]) {
      return;
    }
    const offset = vignetteOffset(order, canonical);
    if (!offset) return;
    const current = working[traitKey];
    const nextConfidence = clampConfidence((current.confidence ?? 0) + offset);
    working = {
      ...working,
      [traitKey]: {
        ...current,
        confidence: nextConfidence
      }
    };
    used = true;
  });
  return { traits: working, usedAnchors: used };
}

function clampConfidence(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return Number(value.toFixed(4));
}
