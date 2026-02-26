import { Prisma } from "@prisma/client";

import { prisma } from "../db/prisma";
import { verifySelfie } from "./selfieVerification";
import { downloadSelfieBytes } from "./selfieStorage";
import { downloadProfilePhotoBytes, normalizeProfilePhotoStorageKey } from "./profilePhotoStorage";
import { deleteTrustMedia, downloadTrustMedia } from "./trustMediaStorage";
import { emitUserVerificationUpdated } from "./domainEvents";
import {
  computeFaceEmbedding,
  cosineSimilarity,
  detectFaceAndLandmarks,
  estimateHeadPose,
  type FaceCheckStep,
  type LivenessValidationInput,
  validateLivenessSteps,
} from "@duet/shared";

type FaceCheckMode = "off" | "optional" | "required_for_matching" | "required_for_messaging";
type FaceCheckStatus = "not_started" | "pending" | "passed" | "failed" | "needs_retry";

type FaceCheckState = {
  enabled: boolean;
  mode: FaceCheckMode;
  status: FaceCheckStatus;
  lastReason: string | null;
  passedAt: string | null;
  duplicateRiskScore: number | null;
  latestAttemptId: string | null;
  nextAction: "start" | "retry" | "wait" | "complete";
};

type FaceCheckAttemptStepMap = Partial<Record<FaceCheckStep, string>>;

type FaceCheckProcessResult = {
  status: FaceCheckStatus;
  reasonCodes: string[];
  profileMatchScore: number;
  duplicateRiskScore: number;
  liveness: ReturnType<typeof validateLivenessSteps>;
};

const REQUIRED_STEPS: FaceCheckStep[] = ["front", "left", "right"];
const OPTIONAL_STEPS: FaceCheckStep[] = ["smile"];
const EMBEDDING_VERSION = "facecheck-heuristic-v1";

const truthyValues = new Set(["1", "true", "yes", "on"]);

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (typeof value !== "string") {
    return fallback;
  }
  return truthyValues.has(value.trim().toLowerCase());
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function parseFinite(value: string | undefined, fallback: number): number {
  const parsed = Number.parseFloat(value ?? "");
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return parsed;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is string => typeof entry === "string").map((entry) => entry.trim()).filter(Boolean);
}

function parseAttemptStepMap(value: unknown): FaceCheckAttemptStepMap {
  if (!value || typeof value !== "object") {
    return {};
  }
  const record = value as Record<string, unknown>;
  const output: FaceCheckAttemptStepMap = {};
  for (const step of [...REQUIRED_STEPS, ...OPTIONAL_STEPS]) {
    const entry = record[step];
    if (typeof entry === "string" && entry.trim().length > 0) {
      output[step] = entry.trim();
    }
  }
  return output;
}

function parseFaceCheckMode(raw: string | undefined): FaceCheckMode {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (normalized === "required_for_matching") {
    return "required_for_matching";
  }
  if (normalized === "required_for_messaging") {
    return "required_for_messaging";
  }
  if (normalized === "optional") {
    return "optional";
  }
  return "off";
}

function isMissingFaceCheckTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as { code?: unknown; message?: unknown; meta?: Record<string, unknown> };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const table = typeof candidate.meta?.table === "string" ? candidate.meta.table.toLowerCase() : "";
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  if (code === "P2021" && (table.includes("face_check_attempts") || message.includes("face_check_attempts"))) {
    return true;
  }
  if (message.includes("face_check_attempts") && (message.includes("does not exist") || message.includes("not found"))) {
    return true;
  }
  return false;
}

function isMissingFaceCheckColumnError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as { code?: unknown; message?: unknown; meta?: Record<string, unknown> };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const column = typeof candidate.meta?.column === "string" ? candidate.meta.column.toLowerCase() : "";
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  if (code === "P2022" && (column.includes("facecheck_") || column.includes("face_embedding"))) {
    return true;
  }
  return message.includes("facecheck_") && (message.includes("does not exist") || message.includes("not found"));
}

function getModeFromUserOverride(value: unknown): FaceCheckMode | null {
  if (value === "off" || value === "optional" || value === "required_for_matching" || value === "required_for_messaging") {
    return value;
  }
  return null;
}

function normalizeFaceCheckStatus(value: unknown): FaceCheckStatus {
  if (value === "pending" || value === "passed" || value === "failed" || value === "needs_retry" || value === "not_started") {
    return value;
  }
  return "not_started";
}

function parseEmbedding(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const output: number[] = [];
  for (const entry of value) {
    if (typeof entry !== "number" || !Number.isFinite(entry)) {
      continue;
    }
    output.push(entry);
  }
  return output;
}

function averageEmbedding(embeddings: number[][]): number[] {
  if (!embeddings.length) {
    return [];
  }
  const dimension = embeddings[0]?.length ?? 0;
  if (!dimension) {
    return [];
  }
  const sums = new Array<number>(dimension).fill(0);
  let used = 0;
  for (const embedding of embeddings) {
    if (embedding.length !== dimension) {
      continue;
    }
    for (let index = 0; index < dimension; index += 1) {
      sums[index] += embedding[index] ?? 0;
    }
    used += 1;
  }
  if (!used) {
    return [];
  }
  return sums.map((value) => value / used);
}

function parseSimilarityThreshold(): number {
  return clamp(parseFinite(process.env.FACE_CHECK_MATCH_THRESHOLD, 0.86), 0.55, 0.995);
}

function parseDuplicateThreshold(): number {
  return clamp(parseFinite(process.env.FACE_CHECK_DUPLICATE_THRESHOLD, 0.95), 0.6, 0.999);
}

function parseMinYawDegrees(): number {
  return clamp(parseFinite(process.env.FACE_CHECK_MIN_YAW_DEG, 8), 3, 30);
}

function parseMaxAttemptsPerDay(): number {
  return clamp(parsePositiveInt(process.env.FACE_CHECK_MAX_ATTEMPTS_PER_DAY, 4), 1, 20);
}

export function getFaceCheckMode(): FaceCheckMode {
  return parseFaceCheckMode(process.env.FACE_CHECK_MODE);
}

export function faceCheckEnabled(): boolean {
  return getFaceCheckMode() !== "off";
}

export function shouldStoreRawFaceCheckImages(): boolean {
  return parseBoolean(process.env.FACE_CHECK_STORE_RAW_IMAGES, false);
}

export function duplicateScanEnabled(): boolean {
  return parseBoolean(process.env.FACE_CHECK_ENABLE_DUPLICATE_SCAN, true);
}

export function isFaceCheckRequiredFor(scope: "matching" | "messaging", mode: FaceCheckMode): boolean {
  if (mode === "off" || mode === "optional") {
    return false;
  }
  if (scope === "matching") {
    return mode === "required_for_matching" || mode === "required_for_messaging";
  }
  return mode === "required_for_messaging";
}

export async function getFaceCheckState(userId: string): Promise<FaceCheckState> {
  const mode = getFaceCheckMode();
  if (mode === "off") {
    return {
      enabled: false,
      mode,
      status: "not_started",
      lastReason: null,
      passedAt: null,
      duplicateRiskScore: null,
      latestAttemptId: null,
      nextAction: "complete",
    };
  }

  try {
    const [user, latestAttempt] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          faceCheckStatus: true,
          faceCheckPassedAt: true,
          faceCheckModeOverride: true,
          faceCheckLastReason: true,
          faceDuplicateRiskScore: true,
        },
      }),
      prisma.faceCheckAttempt.findFirst({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, createdAt: true },
      }),
    ]);
    if (!user) {
      return {
        enabled: true,
        mode,
        status: "not_started",
        lastReason: "user_not_found",
        passedAt: null,
        duplicateRiskScore: null,
        latestAttemptId: null,
        nextAction: "start",
      };
    }
    const effectiveMode = getModeFromUserOverride(user.faceCheckModeOverride) ?? mode;
    const status = normalizeFaceCheckStatus(user.faceCheckStatus);
    const nextAction: FaceCheckState["nextAction"] =
      status === "passed"
        ? "complete"
        : status === "pending"
        ? "wait"
        : status === "failed" || status === "needs_retry"
        ? "retry"
        : "start";

    return {
      enabled: true,
      mode: effectiveMode,
      status,
      lastReason: user.faceCheckLastReason ?? null,
      passedAt: user.faceCheckPassedAt?.toISOString() ?? null,
      duplicateRiskScore: user.faceDuplicateRiskScore ?? null,
      latestAttemptId: latestAttempt?.id ?? null,
      nextAction,
    };
  } catch (error) {
    if (!isMissingFaceCheckTableError(error) && !isMissingFaceCheckColumnError(error)) {
      throw error;
    }
    return {
      enabled: true,
      mode,
      status: "not_started",
      lastReason: "facecheck_schema_unavailable",
      passedAt: null,
      duplicateRiskScore: null,
      latestAttemptId: null,
      nextAction: "wait",
    };
  }
}

export async function createFaceCheckAttempt(userId: string): Promise<{
  attemptId: string;
  requiredSteps: FaceCheckStep[];
  optionalSteps: FaceCheckStep[];
}> {
  const maxAttemptsPerDay = parseMaxAttemptsPerDay();
  const dayStart = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const attemptCount = await prisma.faceCheckAttempt.count({
    where: { userId, createdAt: { gte: dayStart } },
  });
  if (attemptCount >= maxAttemptsPerDay) {
    throw new Error("facecheck_attempt_limit");
  }

  const attempt = await prisma.faceCheckAttempt.create({
    data: {
      userId,
      status: "pending",
      selfieKeys: {} as Prisma.InputJsonValue,
      resultJson: Prisma.JsonNull,
      processingError: null,
    },
    select: { id: true },
  });

  await prisma.user.update({
    where: { id: userId },
    data: {
      faceCheckStatus: "pending",
      faceCheckLastReason: null,
    },
  });

  return {
    attemptId: attempt.id,
    requiredSteps: REQUIRED_STEPS,
    optionalSteps: OPTIONAL_STEPS,
  };
}

export async function saveFaceCheckStepKey(
  attemptId: string,
  step: FaceCheckStep,
  key: string,
): Promise<void> {
  const attempt = await prisma.faceCheckAttempt.findUnique({
    where: { id: attemptId },
    select: { selfieKeys: true },
  });
  if (!attempt) {
    throw new Error("facecheck_attempt_not_found");
  }

  const current = parseAttemptStepMap(attempt.selfieKeys);
  current[step] = key;
  await prisma.faceCheckAttempt.update({
    where: { id: attemptId },
    data: {
      selfieKeys: current as unknown as Prisma.InputJsonValue,
      status: "pending",
      processingError: null,
    },
  });
}

async function loadProfileEmbeddingBuffers(userId: string): Promise<Buffer[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      selfieUrl: true,
      profile: {
        select: {
          photos: true,
        },
      },
    },
  });
  if (!user) {
    return [];
  }

  const buffers: Buffer[] = [];
  if (typeof user.selfieUrl === "string" && user.selfieUrl.trim().length > 0) {
    try {
      buffers.push(await downloadSelfieBytes(user.selfieUrl));
    } catch {
      // Keep best-effort behavior.
    }
  }

  const photoValues = asStringArray(user.profile?.photos);
  for (const value of photoValues.slice(0, 6)) {
    const key = normalizeProfilePhotoStorageKey(value);
    if (!key) {
      continue;
    }
    try {
      buffers.push(await downloadProfilePhotoBytes(key));
    } catch {
      // Keep best-effort behavior.
    }
  }
  return buffers;
}

async function buildStepInference(stepKey: string) {
  const image = await downloadTrustMedia("facecheck", stepKey);
  const quality = await verifySelfie({ image });
  const detection = await detectFaceAndLandmarks(image);
  const embedding = await computeFaceEmbedding(image);
  const pose = detection ? estimateHeadPose(detection.landmarks) : { yaw: 0, pitch: 0, roll: 0 };
  return {
    image,
    quality,
    detection,
    embedding,
    pose,
  };
}

async function computeProfileMatchScore(challengeEmbedding: number[], userId: string): Promise<number> {
  const profileBuffers = await loadProfileEmbeddingBuffers(userId);
  if (!profileBuffers.length) {
    return 0;
  }

  let maxScore = 0;
  for (const photoBuffer of profileBuffers) {
    const profileEmbedding = await computeFaceEmbedding(photoBuffer);
    if (!profileEmbedding.length || profileEmbedding.length !== challengeEmbedding.length) {
      continue;
    }
    maxScore = Math.max(maxScore, cosineSimilarity(challengeEmbedding, profileEmbedding));
  }
  return Number(maxScore.toFixed(3));
}

async function computeDuplicateRisk(challengeEmbedding: number[], userId: string): Promise<number> {
  if (!duplicateScanEnabled()) {
    return 0;
  }
  if (!challengeEmbedding.length) {
    return 0;
  }
  const candidates = await prisma.user.findMany({
    where: {
      id: { not: userId },
      faceCheckStatus: "passed",
      faceEmbeddingJson: { not: Prisma.AnyNull },
    },
    select: {
      faceEmbeddingJson: true,
    },
    take: 4000,
  });
  let maxSimilarity = 0;
  for (const candidate of candidates) {
    const embedding = parseEmbedding(candidate.faceEmbeddingJson);
    if (embedding.length !== challengeEmbedding.length) {
      continue;
    }
    maxSimilarity = Math.max(maxSimilarity, cosineSimilarity(challengeEmbedding, embedding));
  }
  return Number(maxSimilarity.toFixed(3));
}

async function cleanupAttemptImages(stepMap: FaceCheckAttemptStepMap): Promise<void> {
  const keys = Object.values(stepMap).filter((value): value is string => typeof value === "string" && value.length > 0);
  await Promise.all(
    keys.map(async (key) => {
      try {
        await deleteTrustMedia("facecheck", key);
      } catch {
        // Best-effort cleanup.
      }
    }),
  );
}

async function updateAttemptFailure(attemptId: string, reasonCodes: string[], error?: unknown): Promise<void> {
  const reason = reasonCodes[0] ?? "facecheck_failed";
  const errorMessage = error instanceof Error ? error.message : error ? String(error) : null;
  await prisma.faceCheckAttempt.update({
    where: { id: attemptId },
    data: {
      status: "needs_retry",
      processingError: errorMessage,
      resultJson: {
        reasonCodes,
        error: errorMessage,
      } as Prisma.InputJsonValue,
    },
  });
  const attempt = await prisma.faceCheckAttempt.findUnique({
    where: { id: attemptId },
    select: { userId: true },
  });
  if (attempt) {
    await prisma.user.update({
      where: { id: attempt.userId },
      data: {
        faceCheckStatus: "needs_retry",
        faceCheckLastReason: reason,
      },
    });
  }
}

export async function processFaceCheckAttempt(attemptId: string): Promise<FaceCheckProcessResult> {
  const attempt = await prisma.faceCheckAttempt.findUnique({
    where: { id: attemptId },
    select: {
      id: true,
      userId: true,
      selfieKeys: true,
      createdAt: true,
      status: true,
    },
  });
  if (!attempt) {
    throw new Error("facecheck_attempt_not_found");
  }

  const stepMap = parseAttemptStepMap(attempt.selfieKeys);
  const missingRequiredStep = REQUIRED_STEPS.find((step) => !stepMap[step]);
  if (missingRequiredStep) {
    await updateAttemptFailure(attempt.id, [`missing_step_${missingRequiredStep}`]);
    return {
      status: "needs_retry",
      reasonCodes: [`missing_step_${missingRequiredStep}`],
      profileMatchScore: 0,
      duplicateRiskScore: 0,
      liveness: {
        passed: false,
        reasonCodes: ["missing_required_steps"],
        scores: { identityMinSimilarity: 0, yawLeftDelta: 0, yawRightDelta: 0 },
      },
    };
  }

  try {
    const inferenceByStep: LivenessValidationInput = {
      front: null,
      left: null,
      right: null,
      smile: null,
    };

    const stepResults = new Map<FaceCheckStep, Awaited<ReturnType<typeof buildStepInference>>>();
    for (const step of [...REQUIRED_STEPS, ...OPTIONAL_STEPS]) {
      const key = stepMap[step];
      if (!key) continue;
      const inference = await buildStepInference(key);
      stepResults.set(step, inference);
      inferenceByStep[step] = {
        detection: inference.detection,
        embedding: inference.embedding,
        pose: inference.pose,
      };
    }

    const qualityReason = [...stepResults.entries()].find(([, value]) => value.quality.decision === "reject");
    if (qualityReason) {
      const reason = qualityReason[1].quality.reason || "image_quality_reject";
      await updateAttemptFailure(attempt.id, [reason]);
      return {
        status: "needs_retry",
        reasonCodes: [reason],
        profileMatchScore: 0,
        duplicateRiskScore: 0,
        liveness: {
          passed: false,
          reasonCodes: [reason],
          scores: { identityMinSimilarity: 0, yawLeftDelta: 0, yawRightDelta: 0 },
        },
      };
    }

    const liveness = validateLivenessSteps(inferenceByStep, {
      minYawDeltaDegrees: parseMinYawDegrees(),
      minIdentitySimilarity: parseSimilarityThreshold() - 0.12,
    });
    const frontEmbedding = inferenceByStep.front?.embedding ?? [];
    const leftEmbedding = inferenceByStep.left?.embedding ?? [];
    const rightEmbedding = inferenceByStep.right?.embedding ?? [];
    const challengeEmbedding = averageEmbedding([frontEmbedding, leftEmbedding, rightEmbedding]);
    const profileMatchScore = challengeEmbedding.length
      ? await computeProfileMatchScore(challengeEmbedding, attempt.userId)
      : 0;
    const duplicateRiskScore = challengeEmbedding.length
      ? await computeDuplicateRisk(challengeEmbedding, attempt.userId)
      : 0;

    const reasonCodes = [...liveness.reasonCodes];
    const matchThreshold = parseSimilarityThreshold();
    if (profileMatchScore < matchThreshold) {
      reasonCodes.push("profile_face_match_low");
    }
    const duplicateThreshold = parseDuplicateThreshold();
    if (duplicateRiskScore >= duplicateThreshold) {
      reasonCodes.push("duplicate_risk_high");
    }

    const passed = reasonCodes.length === 0;
    const nextStatus: FaceCheckStatus = passed ? "passed" : "needs_retry";
    const primaryReason = reasonCodes[0] ?? (passed ? "facecheck_passed" : "facecheck_failed");
    const checkedAt = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.faceCheckAttempt.update({
        where: { id: attempt.id },
        data: {
          status: nextStatus,
          processingError: null,
          resultJson: {
            reasonCodes,
            profileMatchScore,
            duplicateRiskScore,
            liveness,
            checkedAt: checkedAt.toISOString(),
          } as Prisma.InputJsonValue,
        },
      });

      const previousUser = await tx.user.findUnique({
        where: { id: attempt.userId },
        select: {
          selfieStatus: true,
          phoneVerified: true,
        },
      });

      const updatePayload: Prisma.UserUpdateInput = {
        faceCheckStatus: nextStatus,
        faceCheckLastReason: primaryReason,
        faceDuplicateRiskScore: duplicateRiskScore,
      };
      if (challengeEmbedding.length) {
        updatePayload.faceEmbeddingJson = challengeEmbedding as unknown as Prisma.InputJsonValue;
        updatePayload.faceEmbeddingVersion = EMBEDDING_VERSION;
      }
      if (passed) {
        updatePayload.faceCheckPassedAt = checkedAt;
        updatePayload.selfieStatus = "approved";
        updatePayload.selfieReviewReason = "facecheck_passed";
        updatePayload.selfieLastCheckedAt = checkedAt;
      }

      await tx.user.update({
        where: { id: attempt.userId },
        data: updatePayload,
      });

      if (passed && previousUser && previousUser.selfieStatus !== "approved") {
        await emitUserVerificationUpdated(tx, {
          userId: attempt.userId,
          phoneVerified: previousUser.phoneVerified ?? false,
          selfieStatus: "approved",
          previous: {
            phoneVerified: previousUser.phoneVerified ?? false,
            selfieStatus: previousUser.selfieStatus ?? null,
          },
          source: "facecheck",
        });
      }
    });

    if (!shouldStoreRawFaceCheckImages()) {
      await cleanupAttemptImages(stepMap);
      await prisma.faceCheckAttempt.update({
        where: { id: attempt.id },
        data: {
          selfieKeys: Prisma.JsonNull,
        },
      });
    }

    return {
      status: nextStatus,
      reasonCodes,
      profileMatchScore,
      duplicateRiskScore,
      liveness,
    };
  } catch (error) {
    await updateAttemptFailure(attempt.id, ["facecheck_processing_error"], error);
    throw error;
  }
}
