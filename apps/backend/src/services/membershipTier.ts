import type { MembershipSource } from "../prismaClient";

import { prisma } from "../db/prisma";
import { ACTIVE_MEMBERSHIP_STATUSES, normalizeMembershipStatus } from "./membershipService";

export type MembershipTier = "FREE" | "FOUNDING_VERIFIED" | "VERIFIED";

export const PAYPAL_VERIFIED_PLAN_ENV_KEYS = [
  "PAYPAL_PLAN_ID_VERAMI_MONTHLY",
  "PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP",
  "PAYPAL_PLAN_ID",
  "PAYPAL_VERAMI_PLAN_ID",
] as const;

export const PAYPAL_FOUNDING_PLAN_ENV_KEYS = [
  "PAYPAL_PLAN_ID_FOUNDING_VERIFIED",
  "PAYPAL_PLAN_ID_VERAMI_FOUNDING",
  "PAYPAL_PLAN_ID_FOUNDING",
  "PAYPAL_PLAN_ID_FOUNDING_MONTHLY",
] as const;

const FOUNDING_SEAT_CAP_ENV_KEYS = ["FOUNDING_VERIFIED_SEAT_CAP", "FOUNDING_SEAT_CAP"] as const;
const DEFAULT_FOUNDING_SEAT_CAP = 500;

const FOUNDING_SEAT_RESERVED_STATUSES = ["APPROVAL_PENDING", "APPROVED", "ACTIVE", "SUSPENDED"] as const;

type TierSourceInput = {
  planStatus: string | null | undefined;
  membershipActiveUntil?: Date | null | undefined;
  membershipSource?: MembershipSource | null | undefined;
  paypalPlanId?: string | null | undefined;
};

export type FoundingAvailability = {
  enabled: boolean;
  planId: string | null;
  seatCap: number | null;
  seatsUsed: number;
  seatsRemaining: number | null;
  soldOut: boolean;
};

function normalizeEnvPlanId(value: string | null | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function resolvePlanIdFromEnv(keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = normalizeEnvPlanId(process.env[key]);
    if (value) {
      return value;
    }
  }
  return null;
}

function parseSeatCap(value: string | null | undefined): number | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed.length) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  if (parsed <= 0) {
    return 0;
  }
  return parsed;
}

export function resolveVerifiedPlanId(): string | null {
  return resolvePlanIdFromEnv(PAYPAL_VERIFIED_PLAN_ENV_KEYS);
}

export function resolveFoundingPlanId(): string | null {
  return resolvePlanIdFromEnv(PAYPAL_FOUNDING_PLAN_ENV_KEYS);
}

export function isPayPalPlanId(value: string): boolean {
  return /^P-[A-Z0-9]+$/i.test(value.trim());
}

export function getFoundingSeatCap(): number | null {
  for (const key of FOUNDING_SEAT_CAP_ENV_KEYS) {
    const parsed = parseSeatCap(process.env[key]);
    if (parsed !== null) {
      return parsed;
    }
  }
  return DEFAULT_FOUNDING_SEAT_CAP;
}

function isPlanStatusActive(planStatus: string | null | undefined): boolean {
  return ACTIVE_MEMBERSHIP_STATUSES.has(normalizeMembershipStatus(planStatus ?? "inactive"));
}

function hasCreditMembership(membershipActiveUntil: Date | null | undefined): boolean {
  return Boolean(membershipActiveUntil && membershipActiveUntil > new Date());
}

export function resolveTierFromPlanId(planId: string | null | undefined): MembershipTier | null {
  const normalized = normalizeEnvPlanId(planId);
  if (!normalized) {
    return null;
  }
  const foundingPlanId = resolveFoundingPlanId();
  if (foundingPlanId && normalized === foundingPlanId) {
    return "FOUNDING_VERIFIED";
  }
  const verifiedPlanId = resolveVerifiedPlanId();
  if (verifiedPlanId && normalized === verifiedPlanId) {
    return "VERIFIED";
  }
  return null;
}

export function resolveMembershipSourceFromPlan(
  planId: string | null | undefined,
  planStatus: string | null | undefined,
): MembershipSource | null {
  const active = ACTIVE_MEMBERSHIP_STATUSES.has(normalizeMembershipStatus(planStatus ?? "inactive"));
  if (!active) {
    return null;
  }
  const tier = resolveTierFromPlanId(planId);
  if (tier === "FOUNDING_VERIFIED") {
    return "FOUNDING";
  }
  return "PAYPAL";
}

export function resolveMembershipTier(input: TierSourceInput): MembershipTier {
  const paid = isPlanStatusActive(input.planStatus) || hasCreditMembership(input.membershipActiveUntil);
  if (!paid) {
    return "FREE";
  }

  const tierFromPlan = resolveTierFromPlanId(input.paypalPlanId);
  if (tierFromPlan) {
    return tierFromPlan;
  }

  if (input.membershipSource === "FOUNDING") {
    return "FOUNDING_VERIFIED";
  }

  return "VERIFIED";
}

export async function getFoundingAvailability(): Promise<FoundingAvailability> {
  const planId = resolveFoundingPlanId();
  const seatCap = getFoundingSeatCap();

  if (!planId || !isPayPalPlanId(planId)) {
    return {
      enabled: false,
      planId: planId ?? null,
      seatCap,
      seatsUsed: 0,
      seatsRemaining: seatCap,
      soldOut: false,
    };
  }

  if (seatCap === 0) {
    return {
      enabled: false,
      planId,
      seatCap,
      seatsUsed: 0,
      seatsRemaining: 0,
      soldOut: true,
    };
  }

  if (seatCap === null) {
    return {
      enabled: true,
      planId,
      seatCap: null,
      seatsUsed: 0,
      seatsRemaining: null,
      soldOut: false,
    };
  }

  const reserved = await prisma.paypalSubscription.findMany({
    where: {
      planId,
      status: {
        in: [...FOUNDING_SEAT_RESERVED_STATUSES],
      },
    },
    select: { userId: true },
    distinct: ["userId"],
  });

  const seatsUsed = reserved.length;
  const seatsRemaining = Math.max(0, seatCap - seatsUsed);

  return {
    enabled: true,
    planId,
    seatCap,
    seatsUsed,
    seatsRemaining,
    soldOut: seatsRemaining <= 0,
  };
}
