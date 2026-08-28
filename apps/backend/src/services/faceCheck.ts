import { Prisma } from "../prismaClient";
import { randomBytes, randomInt } from "crypto";

import { prisma } from "../db/prisma";
import { verifySelfie } from "./selfieVerification";
import { downloadSelfieBytes } from "./selfieStorage";
import { downloadProfilePhotoBytes, normalizeProfilePhotoStorageKey } from "./profilePhotoStorage";
import { deleteTrustMedia, downloadTrustMedia } from "./trustMediaStorage";
import { getFaceCheckThresholdsVersion } from "../config/flags";
import { DOMAIN_EVENT_TYPES, emitUserVerificationUpdated, recordDomainEvent } from "./domainEvents";
import {
  computeFaceEmbedding,
  cosineSimilarity,
  detectFaceAndLandmarks,
  estimateHeadPose,
  type FaceCheckStep,
  type LivenessValidationInput,
  validateLivenessSteps,
} from "@duet/shared";

export type FaceCheckMode = "off" | "optional" | "required_for_matching" | "required_for_messaging";
export type FaceCheckGateScope = "matching" | "messaging";
type FaceCheckStatus = "not_started" | "pending" | "processing" | "passed" | "failed" | "needs_retry";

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
type FaceCheckStepNonceMap = Partial<Record<FaceCheckStep, string>>;
type FaceCheckCapturedAtMap = Partial<Record<FaceCheckStep, string>>;
type FaceCheckStepHashMap = Partial<Record<FaceCheckStep, string>>;

type FaceCheckProcessResult = {
  status: FaceCheckStatus;
  reasonCodes: string[];
  profileMatchScore: number;
  duplicateRiskScore: number;
  liveness: ReturnType<typeof validateLivenessSteps>;
};

const LEGACY_REQUIRED_STEPS: FaceCheckStep[] = ["front", "left", "right"];
const LIVE_CAPTURE_STEP_POOL: FaceCheckStep[] = ["left", "right", "look_up", "look_down", "smile"];
const HORIZONTAL_STEPS: FaceCheckStep[] = ["left", "right"];
const EMBEDDING_VERSION = "facecheck-heuristic-v1";
const HEURISTIC_POSE_REASON_CODES = new Set([
  "left_pose_change_too_small",
  "right_pose_change_too_small",
  "up_pose_change_too_small",
  "down_pose_change_too_small",
  "horizontal_pose_change_missing",
]);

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
  for (const step of ["front", "left", "right", "look_up", "look_down", "smile"] as FaceCheckStep[]) {
    const entry = record[step];
    if (typeof entry === "string" && entry.trim().length > 0) {
      output[step] = entry.trim();
    }
  }
  return output;
}

function parseChallengeSteps(value: unknown): FaceCheckStep[] {
  if (!Array.isArray(value)) {
    return [...LEGACY_REQUIRED_STEPS];
  }
  const output: FaceCheckStep[] = [];
  for (const entry of value) {
    if (
      entry === "front" ||
      entry === "left" ||
      entry === "right" ||
      entry === "look_up" ||
      entry === "look_down" ||
      entry === "smile"
    ) {
      if (!output.includes(entry)) {
        output.push(entry);
      }
    }
  }
  return output.length ? output : [...LEGACY_REQUIRED_STEPS];
}

function parseStepNonces(value: unknown): FaceCheckStepNonceMap {
  if (!value || typeof value !== "object") {
    return {};
  }
  const record = value as Record<string, unknown>;
  const output: FaceCheckStepNonceMap = {};
  for (const step of ["front", "left", "right", "look_up", "look_down", "smile"] as FaceCheckStep[]) {
    const entry = record[step];
    if (typeof entry === "string" && entry.trim().length > 0) {
      output[step] = entry.trim();
    }
  }
  return output;
}

function parseCapturedAtMap(value: unknown): FaceCheckCapturedAtMap {
  if (!value || typeof value !== "object") {
    return {};
  }
  const record = value as Record<string, unknown>;
  const output: FaceCheckCapturedAtMap = {};
  for (const step of ["front", "left", "right", "look_up", "look_down", "smile"] as FaceCheckStep[]) {
    const entry = record[step];
    if (typeof entry === "string" && entry.trim().length > 0) {
      output[step] = entry.trim();
    }
  }
  return output;
}

function parseStepHashes(value: unknown): FaceCheckStepHashMap {
  if (!value || typeof value !== "object") {
    return {};
  }
  const record = value as Record<string, unknown>;
  const output: FaceCheckStepHashMap = {};
  for (const step of ["front", "left", "right", "look_up", "look_down", "smile"] as FaceCheckStep[]) {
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
  if (value === "pending" || value === "processing" || value === "passed" || value === "failed" || value === "needs_retry" || value === "not_started") {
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
  return clamp(parsePositiveInt(process.env.FACE_CHECK_MAX_ATTEMPTS_PER_DAY, 12), 1, 20);
}

function parseAttemptTtlMs(): number {
  const seconds = clamp(parsePositiveInt(process.env.FACE_CHECK_ATTEMPT_TTL_SECONDS, 5 * 60), 60, 60 * 30);
  return seconds * 1000;
}

function shuffleSteps(input: FaceCheckStep[]): FaceCheckStep[] {
  const steps = [...input];
  for (let index = steps.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1);
    const current = steps[index]!;
    steps[index] = steps[swapIndex]!;
    steps[swapIndex] = current;
  }
  return steps;
}

function buildLiveCaptureSteps(): FaceCheckStep[] {
  const horizontal = HORIZONTAL_STEPS[randomInt(HORIZONTAL_STEPS.length)] ?? "left";
  const remainingPool = LIVE_CAPTURE_STEP_POOL.filter((step) => step !== horizontal);
  const thirdStep = remainingPool[randomInt(remainingPool.length)] ?? "smile";
  return shuffleSteps(["front", horizontal, thirdStep]);
}

function buildStepNonces(steps: FaceCheckStep[]): FaceCheckStepNonceMap {
  const output: FaceCheckStepNonceMap = {};
  for (const step of steps) {
    output[step] = randomBytes(12).toString("hex");
  }
  return output;
}

function shouldIgnoreHeuristicPoseReason(reason: string): boolean {
  return HEURISTIC_POSE_REASON_CODES.has(reason);
}

export function getFaceCheckMode(): FaceCheckMode {
  if (typeof process.env.FACE_CHECK_ENABLED === "string" && !parseBoolean(process.env.FACE_CHECK_ENABLED, false)) {
    return "off";
  }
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

export function isFaceCheckRequiredFor(scope: FaceCheckGateScope, mode: FaceCheckMode): boolean {
  if (mode === "off" || mode === "optional") {
    return false;
  }
  return (
    (scope === "matching" && mode === "required_for_matching") ||
    (scope === "messaging" && mode === "required_for_messaging")
  );
}

async function userHasFaceCheckReferenceImages(userId: string): Promise<boolean> {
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
    return false;
  }

  if (typeof user.selfieUrl === "string" && user.selfieUrl.trim().length > 0) {
    return true;
  }

  return asStringArray(user.profile?.photos).length > 0;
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
        : status === "pending" || status === "processing"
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
  challengeSteps: FaceCheckStep[];
  stepNonces: Record<string, string>;
  expiresAt: string;
}> {
  if (await userHasFaceCheckReferenceImages(userId)) {
    const maxAttemptsPerDay = parseMaxAttemptsPerDay();
    const dayStart = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const attemptCount = await prisma.faceCheckAttempt.count({
      where: { userId, createdAt: { gte: dayStart } },
    });
    if (attemptCount >= maxAttemptsPerDay) {
      throw new Error("facecheck_attempt_limit");
    }
  }
  const challengeSteps = buildLiveCaptureSteps();
  const stepNonces = buildStepNonces(challengeSteps);
  const expiresAt = new Date(Date.now() + parseAttemptTtlMs());

  const attempt = await prisma.$transaction(async (tx) => {
    const lockedUsers = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE
    `;
    if (lockedUsers.length !== 1) {
      throw new Error("facecheck_user_not_found");
    }
    await tx.faceCheckAttempt.updateMany({
      where: {
        userId,
        status: { in: ["pending", "processing"] },
      },
      data: {
        status: "needs_retry",
        reasonCodes: ["facecheck_superseded"],
        processingError: null,
      },
    });
    const created = await tx.faceCheckAttempt.create({
      data: {
        userId,
        status: "pending",
        challengeSteps: challengeSteps as unknown as Prisma.InputJsonValue,
        stepNonces: stepNonces as unknown as Prisma.InputJsonValue,
        stepCapturedAt: {} as Prisma.InputJsonValue,
        stepHashes: {} as Prisma.InputJsonValue,
        selfieKeys: {} as Prisma.InputJsonValue,
        resultJson: Prisma.JsonNull,
        processingError: null,
        expiresAt,
      },
      select: { id: true },
    });
    await tx.user.update({
      where: { id: userId },
      data: {
        faceCheckStatus: "pending",
        faceCheckLastReason: null,
      },
    });
    return created;
  });

  await recordDomainEvent(prisma, {
    type: DOMAIN_EVENT_TYPES.agentSentinelFaceCheckStarted,
    aggregateType: "face_check_attempt",
    aggregateId: attempt.id,
    payload: {
      memberId: userId,
      attemptId: attempt.id,
      actor: "system",
      timestamp: new Date().toISOString(),
      thresholdVersion: getFaceCheckThresholdsVersion(),
      challengeSteps,
    },
  });

  return {
    attemptId: attempt.id,
    challengeSteps,
    stepNonces: stepNonces as Record<string, string>,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function saveFaceCheckStepKey(
  input: {
    attemptId: string;
    userId: string;
    step: FaceCheckStep;
    key: string;
    nonce: string;
    contentHash?: string | null;
  },
): Promise<{ capturedSteps: number; totalSteps: number }> {
  const { attemptId, userId, step, key, nonce, contentHash } = input;
  const attempt = await prisma.faceCheckAttempt.findUnique({
    where: { id: attemptId },
    select: {
      userId: true,
      status: true,
      challengeSteps: true,
      stepNonces: true,
      stepHashes: true,
      selfieKeys: true,
      expiresAt: true,
      updatedAt: true,
    },
  });
  if (!attempt) {
    throw new Error("facecheck_attempt_not_found");
  }
  if (attempt.userId !== userId) {
    throw new Error("facecheck_attempt_not_found");
  }
  if (attempt.expiresAt && attempt.expiresAt.getTime() < Date.now()) {
    throw new Error("facecheck_attempt_expired");
  }
  if (attempt.status !== "pending") {
    throw new Error("facecheck_already_complete");
  }

  const challengeSteps = parseChallengeSteps(attempt.challengeSteps);
  if (!challengeSteps.includes(step)) {
    throw new Error("facecheck_step_not_requested");
  }
  const nonceMap = parseStepNonces(attempt.stepNonces);
  const expectedNonce = nonceMap[step];
  if (expectedNonce && expectedNonce !== nonce) {
    throw new Error("facecheck_invalid_nonce");
  }
  const current = parseAttemptStepMap(attempt.selfieKeys);
  if (current[step]) {
    throw new Error("facecheck_step_already_uploaded");
  }
  const currentHashes = parseStepHashes(attempt.stepHashes);
  const normalizedHash = typeof contentHash === "string" ? contentHash.trim() : "";
  if (normalizedHash.length > 0) {
    const priorHashes = new Set(Object.values(currentHashes).filter((entry): entry is string => Boolean(entry)));
    if (priorHashes.has(normalizedHash)) {
      throw new Error("facecheck_replay_detected");
    }
    currentHashes[step] = normalizedHash;
  }
  current[step] = key;
  const reserved = await prisma.faceCheckAttempt.updateMany({
    where: { id: attemptId, userId, updatedAt: attempt.updatedAt },
    data: {
      selfieKeys: current as unknown as Prisma.InputJsonValue,
      stepHashes: currentHashes as unknown as Prisma.InputJsonValue,
      status: "pending",
      processingError: null,
    },
  });
  if (reserved.count !== 1) {
    throw new Error("facecheck_step_already_uploaded");
  }
  return {
    capturedSteps: Object.keys(current).length,
    totalSteps: challengeSteps.length,
  };
}

export async function finalizeFaceCheckStepUpload(input: {
  attemptId: string;
  userId: string;
  step: FaceCheckStep;
  key: string;
  capturedAt?: Date;
}): Promise<{ capturedSteps: number; totalSteps: number }> {
  const attempt = await prisma.faceCheckAttempt.findUnique({
    where: { id: input.attemptId },
    select: {
      userId: true,
      status: true,
      challengeSteps: true,
      stepCapturedAt: true,
      selfieKeys: true,
      expiresAt: true,
      updatedAt: true,
    },
  });
  if (!attempt || attempt.userId !== input.userId) {
    throw new Error("facecheck_attempt_not_found");
  }
  if (attempt.expiresAt && attempt.expiresAt.getTime() < Date.now()) {
    throw new Error("facecheck_attempt_expired");
  }
  if (attempt.status !== "pending") {
    throw new Error("facecheck_already_complete");
  }
  const stepMap = parseAttemptStepMap(attempt.selfieKeys);
  if (stepMap[input.step] !== input.key) {
    throw new Error("facecheck_upload_not_reserved");
  }
  const capturedAtMap = parseCapturedAtMap(attempt.stepCapturedAt);
  capturedAtMap[input.step] = (input.capturedAt ?? new Date()).toISOString();
  const finalized = await prisma.faceCheckAttempt.updateMany({
    where: {
      id: input.attemptId,
      userId: input.userId,
      status: "pending",
      updatedAt: attempt.updatedAt,
    },
    data: {
      stepCapturedAt: capturedAtMap as unknown as Prisma.InputJsonValue,
    },
  });
  if (finalized.count !== 1) {
    throw new Error("facecheck_upload_not_finalized");
  }
  return {
    capturedSteps: Object.keys(capturedAtMap).length,
    totalSteps: parseChallengeSteps(attempt.challengeSteps).length,
  };
}

export async function validateFaceCheckAttemptReadyForSubmit(input: {
  attemptId: string;
  userId: string;
}): Promise<void> {
  const attempt = await prisma.faceCheckAttempt.findUnique({
    where: { id: input.attemptId },
    select: {
      userId: true,
      status: true,
      challengeSteps: true,
      stepCapturedAt: true,
      selfieKeys: true,
      expiresAt: true,
    },
  });
  if (!attempt || attempt.userId !== input.userId) {
    throw new Error("facecheck_attempt_not_found");
  }
  if (attempt.expiresAt && attempt.expiresAt.getTime() < Date.now()) {
    throw new Error("facecheck_attempt_expired");
  }
  if (attempt.status !== "pending") {
    throw new Error("facecheck_already_complete");
  }
  const challengeSteps = parseChallengeSteps(attempt.challengeSteps);
  const stepMap = parseAttemptStepMap(attempt.selfieKeys);
  const capturedAtMap = parseCapturedAtMap(attempt.stepCapturedAt);
  if (challengeSteps.some((step) => !stepMap[step])) {
    throw new Error("facecheck_missing_steps");
  }
  if (challengeSteps.some((step) => !capturedAtMap[step])) {
    throw new Error("facecheck_upload_in_progress");
  }
}

export async function claimFaceCheckAttemptForProcessing(input: {
  attemptId: string;
  userId: string;
}): Promise<void> {
  await validateFaceCheckAttemptReadyForSubmit(input);
  const now = new Date();
  const claimed = await prisma.faceCheckAttempt.updateMany({
    where: {
      id: input.attemptId,
      userId: input.userId,
      status: "pending",
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    data: { status: "processing" },
  });
  if (claimed.count !== 1) {
    throw new Error("facecheck_already_complete");
  }
}

export async function clearFaceCheckStepKey(input: {
  attemptId: string;
  userId: string;
  step: FaceCheckStep;
  key: string;
}): Promise<boolean> {
  const attempt = await prisma.faceCheckAttempt.findUnique({
    where: { id: input.attemptId },
    select: {
      userId: true,
      selfieKeys: true,
      stepCapturedAt: true,
      stepHashes: true,
      updatedAt: true,
    },
  });
  if (!attempt || attempt.userId !== input.userId) {
    return false;
  }

  const current = parseAttemptStepMap(attempt.selfieKeys);
  if (current[input.step] !== input.key) {
    return false;
  }
  const currentCapturedAt = parseCapturedAtMap(attempt.stepCapturedAt);
  const currentHashes = parseStepHashes(attempt.stepHashes);
  delete current[input.step];
  delete currentCapturedAt[input.step];
  delete currentHashes[input.step];

  const cleared = await prisma.faceCheckAttempt.updateMany({
    where: {
      id: input.attemptId,
      userId: input.userId,
      updatedAt: attempt.updatedAt,
    },
    data: {
      selfieKeys: current as unknown as Prisma.InputJsonValue,
      stepHashes: currentHashes as unknown as Prisma.InputJsonValue,
    },
  });
  return cleared.count === 1;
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

async function resolveProfileMatchContext(
  challengeEmbedding: number[],
  userId: string,
): Promise<{ score: number; hasReferenceImages: boolean }> {
  const profileBuffers = await loadProfileEmbeddingBuffers(userId);
  if (!profileBuffers.length) {
    return {
      score: 0,
      hasReferenceImages: false,
    };
  }

  let maxScore = 0;
  for (const photoBuffer of profileBuffers) {
    const profileEmbedding = await computeFaceEmbedding(photoBuffer);
    if (!profileEmbedding.length || profileEmbedding.length !== challengeEmbedding.length) {
      continue;
    }
    maxScore = Math.max(maxScore, cosineSimilarity(challengeEmbedding, profileEmbedding));
  }

  return {
    score: Number(maxScore.toFixed(3)),
    hasReferenceImages: true,
  };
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

async function cleanupAttemptImages(stepMap: FaceCheckAttemptStepMap): Promise<boolean> {
  const keys = Object.values(stepMap).filter((value): value is string => typeof value === "string" && value.length > 0);
  const results = await Promise.allSettled(keys.map((key) => deleteTrustMedia("facecheck", key)));
  return results.every((result) => result.status === "fulfilled");
}

async function updateAttemptFailure(attemptId: string, reasonCodes: string[], error?: unknown): Promise<void> {
  const reason = reasonCodes[0] ?? "facecheck_failed";
  const errorMessage = error instanceof Error ? error.message : error ? String(error) : null;
  const attempt = await prisma.$transaction(async (tx) => {
    const current = await tx.faceCheckAttempt.findUnique({
      where: { id: attemptId },
      select: { id: true, userId: true, selfieKeys: true, status: true },
    });
    if (!current || current.status !== "processing") {
      return null;
    }
    const lockedUsers = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "users" WHERE "id" = ${current.userId}::uuid FOR UPDATE
    `;
    if (lockedUsers.length !== 1) {
      return null;
    }
    const transitioned = await tx.faceCheckAttempt.updateMany({
      where: { id: attemptId, status: "processing" },
      data: {
        status: "needs_retry",
        score: 0,
        reasonCodes,
        processingError: errorMessage,
        resultJson: {
          reasonCodes,
          error: errorMessage,
        } as Prisma.InputJsonValue,
      },
    });
    if (transitioned.count !== 1) {
      return null;
    }
    const latestAttempt = await tx.faceCheckAttempt.findFirst({
      where: { userId: current.userId },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (latestAttempt?.id === current.id) {
      await tx.user.update({
        where: { id: current.userId },
        data: {
          faceCheckStatus: "needs_retry",
          faceCheckLastReason: reason,
        },
      });
      await recordDomainEvent(tx, {
        type: DOMAIN_EVENT_TYPES.agentSentinelFaceCheckRejected,
        aggregateType: "face_check_attempt",
        aggregateId: attemptId,
        payload: {
          memberId: current.userId,
          attemptId,
          actor: "system",
          timestamp: new Date().toISOString(),
          thresholdVersion: getFaceCheckThresholdsVersion(),
          reasons: reasonCodes,
        },
      });
    }
    return current;
  });
  if (attempt) {
    const stepMap = parseAttemptStepMap(attempt.selfieKeys);
    if (Object.keys(stepMap).length) {
      const mediaDeleted = await cleanupAttemptImages(stepMap);
      if (mediaDeleted) {
        await prisma.faceCheckAttempt.update({
          where: { id: attemptId },
          data: {
            selfieKeys: Prisma.JsonNull,
            mediaDeletedAt: new Date(),
          },
        });
      } else {
        console.error("facecheck rejected media cleanup incomplete", { attemptId });
      }
    }
  }
}

export async function validateFaceCheckStepUpload(input: {
  attemptId: string;
  userId: string;
  step: FaceCheckStep;
  nonce: string;
  contentHash?: string | null;
}): Promise<void> {
  const attempt = await prisma.faceCheckAttempt.findUnique({
    where: { id: input.attemptId },
    select: {
      userId: true,
      status: true,
      challengeSteps: true,
      stepNonces: true,
      stepHashes: true,
      selfieKeys: true,
      expiresAt: true,
    },
  });
  if (!attempt || attempt.userId !== input.userId) {
    throw new Error("facecheck_attempt_not_found");
  }
  if (attempt.expiresAt && attempt.expiresAt.getTime() < Date.now()) {
    throw new Error("facecheck_attempt_expired");
  }
  if (attempt.status !== "pending") {
    throw new Error("facecheck_already_complete");
  }
  const challengeSteps = parseChallengeSteps(attempt.challengeSteps);
  if (!challengeSteps.includes(input.step)) {
    throw new Error("facecheck_step_not_requested");
  }
  const expectedNonce = parseStepNonces(attempt.stepNonces)[input.step];
  if (expectedNonce && expectedNonce !== input.nonce) {
    throw new Error("facecheck_invalid_nonce");
  }
  if (parseAttemptStepMap(attempt.selfieKeys)[input.step]) {
    throw new Error("facecheck_step_already_uploaded");
  }
  const normalizedHash = typeof input.contentHash === "string" ? input.contentHash.trim() : "";
  if (normalizedHash.length > 0) {
    const priorHashes = new Set(
      Object.values(parseStepHashes(attempt.stepHashes)).filter(
        (entry): entry is string => Boolean(entry),
      ),
    );
    if (priorHashes.has(normalizedHash)) {
      throw new Error("facecheck_replay_detected");
    }
  }
}

export async function processFaceCheckAttempt(attemptId: string): Promise<FaceCheckProcessResult> {
  const attempt = await prisma.faceCheckAttempt.findUnique({
    where: { id: attemptId },
    select: {
      id: true,
      userId: true,
      challengeSteps: true,
      selfieKeys: true,
      stepCapturedAt: true,
      createdAt: true,
      status: true,
      expiresAt: true,
    },
  });
  if (!attempt) {
    throw new Error("facecheck_attempt_not_found");
  }
  if (attempt.status !== "processing") {
    throw new Error("facecheck_attempt_not_claimed");
  }
  if (attempt.expiresAt && attempt.expiresAt.getTime() <= Date.now()) {
    const reasonCodes = ["facecheck_attempt_expired"];
    await updateAttemptFailure(attempt.id, reasonCodes);
    return {
      status: "needs_retry",
      reasonCodes,
      profileMatchScore: 0,
      duplicateRiskScore: 0,
      liveness: {
        passed: false,
        reasonCodes,
        scores: { identityMinSimilarity: 0, yawLeftDelta: 0, yawRightDelta: 0, pitchUpDelta: 0, pitchDownDelta: 0 },
      },
    };
  }

  const stepMap = parseAttemptStepMap(attempt.selfieKeys);
  const challengeSteps = parseChallengeSteps(attempt.challengeSteps);
  const capturedAtMap = parseCapturedAtMap(attempt.stepCapturedAt);
  if (challengeSteps.some((step) => stepMap[step] && !capturedAtMap[step])) {
    throw new Error("facecheck_upload_in_progress");
  }
  const missingRequiredStep = challengeSteps.find((step) => !stepMap[step]);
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
        scores: { identityMinSimilarity: 0, yawLeftDelta: 0, yawRightDelta: 0, pitchUpDelta: 0, pitchDownDelta: 0 },
      },
    };
  }

  try {
    const inferenceByStep: LivenessValidationInput = {
      front: null,
      left: null,
      right: null,
      look_up: null,
      look_down: null,
      smile: null,
    };

    const stepResults = new Map<FaceCheckStep, Awaited<ReturnType<typeof buildStepInference>>>();
    for (const step of challengeSteps) {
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
          scores: { identityMinSimilarity: 0, yawLeftDelta: 0, yawRightDelta: 0, pitchUpDelta: 0, pitchDownDelta: 0 },
        },
      };
    }

    const liveness = validateLivenessSteps(inferenceByStep, {
      minYawDeltaDegrees: parseMinYawDegrees(),
      minIdentitySimilarity: parseSimilarityThreshold() - 0.12,
    });
    const challengeEmbeddings = challengeSteps
      .map((step) => inferenceByStep[step]?.embedding ?? [])
      .filter((embedding) => Array.isArray(embedding) && embedding.length > 0);
    const challengeEmbedding = averageEmbedding(challengeEmbeddings);
    const profileMatch = challengeEmbedding.length
      ? await resolveProfileMatchContext(challengeEmbedding, attempt.userId)
      : { score: 0, hasReferenceImages: false };
    const profileMatchScore = profileMatch.score;
    const duplicateRiskScore = challengeEmbedding.length
      ? await computeDuplicateRisk(challengeEmbedding, attempt.userId)
      : 0;

    const reasonCodes = liveness.reasonCodes.filter((reason) => !shouldIgnoreHeuristicPoseReason(reason));
    const matchThreshold = parseSimilarityThreshold();
    if (profileMatch.hasReferenceImages && profileMatchScore < matchThreshold) {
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
      const lockedUsers = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "users" WHERE "id" = ${attempt.userId}::uuid FOR UPDATE
      `;
      if (lockedUsers.length !== 1) {
        throw new Error("facecheck_attempt_stale");
      }
      const latestAttempt = await tx.faceCheckAttempt.findFirst({
        where: { userId: attempt.userId },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (latestAttempt?.id !== attempt.id) {
        throw new Error("facecheck_attempt_stale");
      }
      const finalized = await tx.faceCheckAttempt.updateMany({
        where: {
          id: attempt.id,
          status: "processing",
          OR: [{ expiresAt: null }, { expiresAt: { gt: checkedAt } }],
        },
        data: {
          status: nextStatus,
          score: profileMatchScore,
          reasonCodes,
          processingError: null,
          resultJson: {
            reasonCodes,
            profileMatchScore,
            duplicateRiskScore,
            liveness,
            challengeSteps,
            checkedAt: checkedAt.toISOString(),
          } as Prisma.InputJsonValue,
        },
      });
      if (finalized.count !== 1) {
        throw new Error("facecheck_attempt_stale");
      }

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

      await recordDomainEvent(tx, {
        type: passed
          ? DOMAIN_EVENT_TYPES.agentSentinelFaceCheckApproved
          : DOMAIN_EVENT_TYPES.agentSentinelFaceCheckRejected,
        aggregateType: "face_check_attempt",
        aggregateId: attempt.id,
        payload: {
          memberId: attempt.userId,
          attemptId: attempt.id,
          actor: "system",
          timestamp: checkedAt.toISOString(),
          thresholdVersion: getFaceCheckThresholdsVersion(),
          reasons: reasonCodes,
        },
      });
    });

    if (!shouldStoreRawFaceCheckImages()) {
      const mediaDeleted = await cleanupAttemptImages(stepMap);
      if (mediaDeleted) {
        await prisma.faceCheckAttempt.update({
          where: { id: attempt.id },
          data: {
            selfieKeys: Prisma.JsonNull,
            mediaDeletedAt: new Date(),
          },
        });
      } else {
        console.error("facecheck processed media cleanup incomplete", { attemptId: attempt.id });
      }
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
