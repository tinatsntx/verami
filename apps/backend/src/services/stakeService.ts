import type { StakeIntent } from "@prisma/client";
import Stripe from "stripe";

import { prisma } from "../db/prisma";

export const STAKE_STATUSES = [
  "hold_placed",
  "requires_action",
  "requires_capture",
  "captured",
  "canceled",
  "expired",
] as const;

export type StakeStatus = (typeof STAKE_STATUSES)[number];

const STATUS_MAP: Record<string, StakeStatus> = {
  requires_payment_method: "requires_action",
  requires_confirmation: "requires_action",
  requires_action: "requires_action",
  processing: "hold_placed",
  requires_capture: "requires_capture",
  canceled: "canceled",
  succeeded: "captured",
};

export function mapPaymentIntentStatus(status?: string | null): StakeStatus {
  if (!status) {
    return "hold_placed";
  }
  return STATUS_MAP[status] ?? "hold_placed";
}

export function computeAuthExpiry(createdAt: Date): Date {
  const expiry = new Date(createdAt.getTime());
  expiry.setDate(expiry.getDate() + 6);
  return expiry;
}

export async function upsertStakeIntent(params: {
  userId: string;
  dateId?: string | null;
  paymentIntent: Stripe.PaymentIntent;
  amountCents: number;
  currency: string;
}): Promise<StakeIntent> {
  const status = mapPaymentIntentStatus(params.paymentIntent.status);
  const authExpiry = computeAuthExpiry(new Date(params.paymentIntent.created * 1000 || Date.now()));
  return prisma.stakeIntent.upsert({
    where: { stripePaymentIntentId: params.paymentIntent.id },
    create: {
      userId: params.userId,
      dateId: params.dateId ?? null,
      amountCents: params.amountCents,
      currency: params.currency,
      stripePaymentIntentId: params.paymentIntent.id,
      status,
      authExpiresAt: authExpiry,
    },
    update: {
      status,
      authExpiresAt: authExpiry,
      amountCents: params.amountCents,
      currency: params.currency,
      dateId: params.dateId ?? null,
    },
  });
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
  } catch (error) {
    return null;
  }
}
