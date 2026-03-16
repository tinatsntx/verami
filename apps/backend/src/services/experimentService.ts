import crypto from "crypto";
import type { Prisma } from "../prismaClient";

import { experimentsEnabled } from "../config/flags";
import { prisma } from "../db/prisma";

const DEFAULT_VARIANT = "control";

export type AllocationEntry = {
  variant: string;
  weight: number;
};

export type ExperimentContext = {
  experimentId: string | null;
  key: string;
  variant: string;
  reason: string;
};

type ExperimentRecord = {
  id: string;
  key: string;
  active: boolean;
  startAt: Date | null;
  endAt: Date | null;
  allocation: unknown;
};

function logExperimentEvent(event: string, payload: Record<string, unknown>) {
  console.info(JSON.stringify({ event, ...payload }));
}

function normalizeWeight(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  return value;
}

function normalizeVariant(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

export function normalizeAllocation(raw: unknown): AllocationEntry[] {
  const entries: AllocationEntry[] = [];

  const pushEntry = (variantValue: unknown, weightValue: unknown) => {
    const variant = normalizeVariant(variantValue);
    const weight = normalizeWeight(weightValue);
    if (!variant || weight <= 0) return;
    entries.push({ variant, weight });
  };

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === "object") {
        const record = item as Record<string, unknown>;
        pushEntry(record.variant ?? record.name ?? record.key, record.weight ?? record.share ?? record.percent);
      }
    }
    return entries;
  }

  if (raw && typeof raw === "object") {
    const record = raw as Record<string, unknown>;
    const variants = record.variants;
    if (Array.isArray(variants)) {
      return normalizeAllocation(variants);
    }
    Object.entries(record).forEach(([key, value]) => {
      pushEntry(key, value);
    });
  }

  return entries;
}

function hashToBucket(experimentKey: string, userId: string): number {
  const digest = crypto.createHash("sha256").update(`${experimentKey}:${userId}`).digest("hex");
  const bucket = Number.parseInt(digest.slice(0, 8), 16) / 0xffffffff;
  return bucket;
}

export function pickVariant(experimentKey: string, userId: string, allocation: AllocationEntry[]): string {
  if (!allocation.length) return DEFAULT_VARIANT;
  const total = allocation.reduce((sum, entry) => sum + entry.weight, 0);
  if (total <= 0) return DEFAULT_VARIANT;
  const bucket = hashToBucket(experimentKey, userId);
  let cumulative = 0;
  for (const entry of allocation) {
    cumulative += entry.weight / total;
    if (bucket <= cumulative) {
      return entry.variant;
    }
  }
  return allocation[allocation.length - 1].variant;
}

function isExperimentActive(experiment: ExperimentRecord): boolean {
  if (!experiment.active) return false;
  const now = Date.now();
  if (experiment.startAt && experiment.startAt.getTime() > now) return false;
  if (experiment.endAt && experiment.endAt.getTime() < now) return false;
  return true;
}

export async function resolveExperimentContext(params: {
  userId: string;
  key: string;
  requestId?: string | null;
}): Promise<ExperimentContext> {
  const { userId, key, requestId } = params;
  if (!experimentsEnabled()) {
    return { experimentId: null, key, variant: DEFAULT_VARIANT, reason: "disabled" };
  }

  let experiment: ExperimentRecord | null = null;
  try {
    experiment = (await prisma.experiment.findUnique({ where: { key } })) as ExperimentRecord | null;
  } catch (error) {
    console.warn("experiment_lookup_failed", { key, userId, requestId, error });
  }

  if (!experiment || !isExperimentActive(experiment)) {
    return { experimentId: null, key, variant: DEFAULT_VARIANT, reason: "inactive" };
  }

  const allocation = normalizeAllocation(experiment.allocation);
  const desiredVariant = pickVariant(experiment.key, userId, allocation);
  let assignment = null;
  let created = false;

  try {
    assignment = await prisma.experimentAssignment.findUnique({
      where: { experimentId_userId: { experimentId: experiment.id, userId } },
    });
    if (!assignment) {
      assignment = await prisma.experimentAssignment.create({
        data: {
          experimentId: experiment.id,
          userId,
          variant: desiredVariant,
          reason: "auto",
        },
      });
      created = true;
    }
  } catch (error) {
    console.warn("experiment_assignment_failed", { experimentId: experiment.id, userId, requestId, error });
    assignment = await prisma.experimentAssignment
      .findUnique({ where: { experimentId_userId: { experimentId: experiment.id, userId } } })
      .catch(() => null);
  }

  const variant = assignment?.variant ?? desiredVariant;
  const reason = assignment?.reason ?? "auto";

  logExperimentEvent("experiment.assignment", {
    experimentKey: experiment.key,
    experimentId: experiment.id,
    userId,
    variant,
    reason,
    assigned: created,
    requestId,
  });

  return { experimentId: experiment.id, key: experiment.key, variant, reason };
}

export async function recordExperimentExposure(params: {
  experimentId: string | null;
  userId: string;
  variant: string;
  surface: string;
  requestId?: string | null;
}): Promise<void> {
  const { experimentId, userId, variant, surface, requestId } = params;
  if (!experimentId) return;
  try {
    await prisma.experimentExposure.create({
      data: {
        experimentId,
        userId,
        variant,
        surface,
      },
    });
    logExperimentEvent("experiment.exposure", { experimentId, userId, variant, surface, requestId });
  } catch (error) {
    console.warn("experiment_exposure_failed", { experimentId, userId, surface, requestId, error });
  }
}

export async function recordExperimentOutcome(params: {
  experimentId: string | null;
  userId: string;
  variant: string;
  type: string;
  meta?: Prisma.InputJsonValue | null;
  requestId?: string | null;
}): Promise<void> {
  const { experimentId, userId, variant, type, meta, requestId } = params;
  if (!experimentId) return;
  try {
    await prisma.experimentOutcome.create({
      data: {
        experimentId,
        userId,
        variant,
        type,
        meta: meta ?? undefined,
      },
    });
    logExperimentEvent("experiment.outcome", { experimentId, userId, variant, type, requestId });
  } catch (error) {
    console.warn("experiment_outcome_failed", { experimentId, userId, type, requestId, error });
  }
}

export async function setExperimentAssignmentOverride(params: {
  experimentId: string;
  userId: string;
  variant: string;
  requestId?: string | null;
}): Promise<void> {
  const { experimentId, userId, variant, requestId } = params;
  const existing = await prisma.experimentAssignment
    .findUnique({ where: { experimentId_userId: { experimentId, userId } } })
    .catch(() => null);

  if (existing) {
    await prisma.experimentAssignment.update({
      where: { experimentId_userId: { experimentId, userId } },
      data: { variant, reason: "manual" },
    });
  } else {
    await prisma.experimentAssignment.create({
      data: {
        experimentId,
        userId,
        variant,
        reason: "manual",
      },
    });
  }

  logExperimentEvent("experiment.override", { experimentId, userId, variant, requestId });
}
