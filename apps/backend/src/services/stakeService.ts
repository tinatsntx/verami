import type { StakeIntent } from "../prismaClient";

import { prisma } from "../db/prisma";

export const STAKE_STATUSES = ["pending_approval", "authorized", "captured", "voided", "expired"] as const;

export type StakeStatus = (typeof STAKE_STATUSES)[number];

const PAYPAL_AUTH_VALID_DAYS = 29;

export function computePaypalAuthExpiry(base: Date = new Date()): Date {
  const expiry = new Date(base.getTime());
  expiry.setDate(expiry.getDate() + PAYPAL_AUTH_VALID_DAYS);
  return expiry;
}

export async function createPaypalStakeIntent(params: {
  userId: string;
  dateId?: string | null;
  orderId: string;
  amountCents: number;
  currency: string;
}): Promise<StakeIntent> {
  return prisma.stakeIntent.create({
    data: {
      userId: params.userId,
      dateId: params.dateId ?? null,
      provider: "paypal",
      amountCents: params.amountCents,
      currency: params.currency,
      paypalOrderId: params.orderId,
      status: "pending_approval",
    },
  });
}

export async function markStakeAuthorized(orderId: string, authorizationId: string): Promise<StakeIntent> {
  return prisma.stakeIntent.update({
    where: { paypalOrderId: orderId },
    data: {
      paypalAuthorizationId: authorizationId,
      status: "authorized",
      authExpiresAt: computePaypalAuthExpiry(),
    },
  });
}

export async function updateStakeStatusById(
  stakeIntentId: string,
  status: StakeStatus,
  extra: Partial<StakeIntent> = {},
): Promise<StakeIntent> {
  return prisma.stakeIntent.update({
    where: { id: stakeIntentId },
    data: {
      status,
      ...extra,
    },
  });
}

export async function getStakeIntentById(id: string): Promise<StakeIntent | null> {
  return prisma.stakeIntent.findUnique({ where: { id } });
}

export async function getStakeIntentByOrderId(orderId: string): Promise<StakeIntent | null> {
  return prisma.stakeIntent.findUnique({ where: { paypalOrderId: orderId } });
}

export async function listActiveStakes(filters: { userId?: string; dateId?: string | null } = {}): Promise<StakeIntent[]> {
  return prisma.stakeIntent.findMany({
    where: {
      provider: "paypal",
      status: { in: ["pending_approval", "authorized"] },
      ...(filters.userId ? { userId: filters.userId } : {}),
      ...(filters.dateId ? { dateId: filters.dateId } : {}),
    },
    orderBy: { createdAt: "desc" },
  });
}

const STRIPE_STATUS_MAP: Record<string, StakeStatus> = {
  requires_payment_method: "pending_approval",
  requires_confirmation: "pending_approval",
  requires_action: "pending_approval",
  processing: "pending_approval",
  requires_capture: "authorized",
  canceled: "voided",
  succeeded: "captured",
};

export function mapPaymentIntentStatus(status?: string | null): StakeStatus {
  if (!status) {
    return "pending_approval";
  }
  return STRIPE_STATUS_MAP[status] ?? "pending_approval";
}

export async function updateStakeIntentStatus(
  paymentIntentId: string,
  status: StakeStatus,
): Promise<StakeIntent | null> {
  try {
    return await prisma.stakeIntent.update({
      where: { stripePaymentIntentId: paymentIntentId },
      data: {
        status,
        updatedAt: new Date(),
      },
    });
  } catch {
    return null;
  }
}
