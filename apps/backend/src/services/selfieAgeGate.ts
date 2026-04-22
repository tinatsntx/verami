import sharp from "sharp";
import { Prisma } from "../prismaClient";

import { prisma } from "../db/prisma";
import { idAgeCheckFallbackEnabled } from "./idAgeCheck";

export type SelfieAgeGateBucket = "likely_adult" | "unsure" | "likely_minor";

export type SelfieAgeGateResult = {
  bucket: SelfieAgeGateBucket;
  reasonCodes: string[];
  provider: string;
};

export type SelfieAgeGateState = {
  enabled: boolean;
  bucket: SelfieAgeGateBucket | null;
  checkedAt: string | null;
  reasonCodes: string[];
  retriesRemaining: number;
  requiresIdAgeCheck: boolean;
  blocked: boolean;
};

const SELFIE_AGE_GATE_SIGNAL_KIND = "selfie_age_gate";
// TODO: swap this heuristic stub for a production age-eligibility provider.
const SELFIE_AGE_GATE_PROVIDER = "stub_quality_heuristic_v1";
const truthyValues = new Set(["1", "true", "yes", "on"]);
const forcedBuckets = new Set<SelfieAgeGateBucket>(["likely_adult", "unsure", "likely_minor"]);

type StoredSignal = {
  createdAt: Date;
  context: unknown;
  reasons: unknown;
};

function parseBooleanEnv(value: string | undefined, fallback: boolean): boolean {
  if (typeof value !== "string") {
    return fallback;
  }
  return truthyValues.has(value.trim().toLowerCase());
}

function parsePositiveIntEnv(value: string | undefined, fallback: number): number {
  if (typeof value !== "string") {
    return fallback;
  }
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

const MAX_UNSURE_ATTEMPTS = parsePositiveIntEnv(process.env.SELFIE_AGE_GATE_MAX_UNSURE_ATTEMPTS, 3);
const MAX_LIKELY_MINOR_ATTEMPTS = parsePositiveIntEnv(process.env.SELFIE_AGE_GATE_MAX_LIKELY_MINOR_ATTEMPTS, 2);

function normalizeReasonCodes(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function normalizeBucket(value: unknown): SelfieAgeGateBucket | null {
  if (value !== "likely_adult" && value !== "unsure" && value !== "likely_minor") {
    return null;
  }
  return value;
}

function bucketFromSignal(signal: StoredSignal): SelfieAgeGateBucket | null {
  if (signal.context && typeof signal.context === "object") {
    const context = signal.context as Record<string, unknown>;
    const contextBucket = normalizeBucket(context.bucket);
    if (contextBucket) {
      return contextBucket;
    }
  }
  const reasons = normalizeReasonCodes(signal.reasons);
  if (reasons.includes("likely_minor")) {
    return "likely_minor";
  }
  if (reasons.includes("unsure")) {
    return "unsure";
  }
  if (reasons.includes("likely_adult")) {
    return "likely_adult";
  }
  return null;
}

function reasonCodesFromSignal(signal: StoredSignal): string[] {
  if (signal.context && typeof signal.context === "object") {
    const context = signal.context as Record<string, unknown>;
    const contextReasonCodes = normalizeReasonCodes(context.reason_codes);
    if (contextReasonCodes.length) {
      return contextReasonCodes;
    }
  }
  return normalizeReasonCodes(signal.reasons);
}

async function loadSignals(userId: string): Promise<StoredSignal[]> {
  return prisma.moderationSignal.findMany({
    where: { userId, kind: SELFIE_AGE_GATE_SIGNAL_KIND },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      createdAt: true,
      context: true,
      reasons: true,
    },
  });
}

function scoreForBucket(bucket: SelfieAgeGateBucket): number {
  if (bucket === "likely_minor") return 1;
  if (bucket === "unsure") return 0.5;
  return 0;
}

function calculateRetriesRemaining(bucket: SelfieAgeGateBucket | null, minorAttempts: number, unsureAttempts: number): number {
  if (bucket === "likely_minor") {
    return Math.max(0, MAX_LIKELY_MINOR_ATTEMPTS - minorAttempts);
  }
  if (bucket === "unsure") {
    return Math.max(0, MAX_UNSURE_ATTEMPTS - unsureAttempts);
  }
  return 0;
}

function stateFromLatestSignal(
  latest: StoredSignal | null,
  minorAttempts: number,
  unsureAttempts: number,
): SelfieAgeGateState {
  const bucket = latest ? bucketFromSignal(latest) : null;
  const checkedAt = latest ? latest.createdAt.toISOString() : null;
  const reasonCodes = latest ? reasonCodesFromSignal(latest) : [];
  const requiresIdAgeCheck =
    (bucket === "likely_minor" && minorAttempts >= MAX_LIKELY_MINOR_ATTEMPTS) ||
    (bucket === "unsure" && unsureAttempts >= MAX_UNSURE_ATTEMPTS);
  const blocked = requiresIdAgeCheck && !idAgeCheckFallbackEnabled();
  return {
    enabled: true,
    bucket,
    checkedAt,
    reasonCodes,
    retriesRemaining: requiresIdAgeCheck ? 0 : calculateRetriesRemaining(bucket, minorAttempts, unsureAttempts),
    requiresIdAgeCheck,
    blocked,
  };
}

function buildDisabledState(): SelfieAgeGateState {
  return {
    enabled: false,
    bucket: null,
    checkedAt: null,
    reasonCodes: [],
    retriesRemaining: 0,
    requiresIdAgeCheck: false,
    blocked: false,
  };
}

export function selfieAgeGateEnabled(): boolean {
  if (typeof process.env.SELFIE_AGE_GATE_ENABLED === "string") {
    return parseBooleanEnv(process.env.SELFIE_AGE_GATE_ENABLED, false);
  }
  return parseBooleanEnv(process.env.ENABLE_SELFIE_AGE_GATE, false);
}

export function isSelfieAgeGateEligible(state: SelfieAgeGateState): boolean {
  if (!state.enabled) {
    return true;
  }
  return state.bucket === "likely_adult";
}

export async function evaluateSelfieAgeGate(input: { image: Buffer }): Promise<SelfieAgeGateResult> {
  const forced = process.env.SELFIE_AGE_GATE_FORCE_BUCKET?.trim().toLowerCase() as SelfieAgeGateBucket | undefined;
  if (forced && forcedBuckets.has(forced)) {
    return {
      bucket: forced,
      reasonCodes: ["forced_bucket"],
      provider: SELFIE_AGE_GATE_PROVIDER,
    };
  }

  try {
    const image = sharp(input.image, { failOnError: false });
    const metadata = await image.metadata();
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    if (Math.min(width, height) < 480) {
      return {
        bucket: "unsure",
        reasonCodes: ["image_quality_low"],
        provider: SELFIE_AGE_GATE_PROVIDER,
      };
    }

    const stats = await image.stats();
    const brightness =
      stats.channels.reduce((sum, channel) => sum + (channel?.mean ?? 0), 0) /
      Math.max(1, stats.channels.length);
    const contrast =
      stats.channels.reduce((sum, channel) => sum + (channel?.stdev ?? 0), 0) /
      Math.max(1, stats.channels.length);

    if (brightness < 35 || brightness > 235) {
      return {
        bucket: "unsure",
        reasonCodes: ["lighting_unclear"],
        provider: SELFIE_AGE_GATE_PROVIDER,
      };
    }

    if (contrast < 18) {
      return {
        bucket: "unsure",
        reasonCodes: ["low_contrast"],
        provider: SELFIE_AGE_GATE_PROVIDER,
      };
    }

    return {
      bucket: "likely_adult",
      reasonCodes: ["heuristic_clear_capture"],
      provider: SELFIE_AGE_GATE_PROVIDER,
    };
  } catch {
    return {
      bucket: "unsure",
      reasonCodes: ["analysis_failed"],
      provider: SELFIE_AGE_GATE_PROVIDER,
    };
  }
}

export async function getSelfieAgeGateState(userId: string): Promise<SelfieAgeGateState> {
  if (!selfieAgeGateEnabled()) {
    return buildDisabledState();
  }

  const signals = await loadSignals(userId);
  const minorAttempts = signals.filter((signal) => bucketFromSignal(signal) === "likely_minor").length;
  const unsureAttempts = signals.filter((signal) => bucketFromSignal(signal) === "unsure").length;
  return stateFromLatestSignal(signals[0] ?? null, minorAttempts, unsureAttempts);
}

export async function recordSelfieAgeGateResult(userId: string, result: SelfieAgeGateResult): Promise<SelfieAgeGateState> {
  if (!selfieAgeGateEnabled()) {
    return buildDisabledState();
  }

  const existingSignals = await loadSignals(userId);
  const previousMinorAttempts = existingSignals.filter((signal) => bucketFromSignal(signal) === "likely_minor").length;
  const previousUnsureAttempts = existingSignals.filter((signal) => bucketFromSignal(signal) === "unsure").length;
  const nextMinorAttempts = result.bucket === "likely_minor" ? previousMinorAttempts + 1 : previousMinorAttempts;
  const nextUnsureAttempts = result.bucket === "unsure" ? previousUnsureAttempts + 1 : previousUnsureAttempts;
  const checkedAt = new Date();
  const requiresIdAgeCheck =
    (result.bucket === "likely_minor" && nextMinorAttempts >= MAX_LIKELY_MINOR_ATTEMPTS) ||
    (result.bucket === "unsure" && nextUnsureAttempts >= MAX_UNSURE_ATTEMPTS);
  const blocked = requiresIdAgeCheck && !idAgeCheckFallbackEnabled();
  const retriesRemaining = requiresIdAgeCheck
    ? 0
    : calculateRetriesRemaining(result.bucket, nextMinorAttempts, nextUnsureAttempts);
  const reasonCodes = result.reasonCodes.length ? result.reasonCodes : ["no_reason_provided"];
  const context = {
    bucket: result.bucket,
    provider: result.provider,
    checked_at: checkedAt.toISOString(),
    reason_codes: reasonCodes,
    unsure_attempts: nextUnsureAttempts,
    likely_minor_attempts: nextMinorAttempts,
    retries_remaining: retriesRemaining,
    requires_id_age_check: requiresIdAgeCheck,
    blocked,
  };

  await prisma.moderationSignal.create({
    data: {
      userId,
      kind: SELFIE_AGE_GATE_SIGNAL_KIND,
      score: scoreForBucket(result.bucket),
      reasons: reasonCodes as unknown as Prisma.InputJsonValue,
      context: context as unknown as Prisma.InputJsonValue,
      createdAt: checkedAt,
    },
  });

  return {
    enabled: true,
    bucket: result.bucket,
    checkedAt: checkedAt.toISOString(),
    reasonCodes,
    retriesRemaining,
    requiresIdAgeCheck,
    blocked,
  };
}
