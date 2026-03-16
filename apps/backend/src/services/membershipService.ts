import type { MembershipSource, Prisma, User } from "../prismaClient";

import { prisma } from "../db/prisma";

export const MEMBERSHIP_STATUSES = ["inactive", "active_trial", "active_paid", "past_due", "canceled"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const ACTIVE_MEMBERSHIP_STATUSES = new Set<MembershipStatus>(["active_trial", "active_paid"]);

type MembershipUpdateExtras = {
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  paypalSubscriptionId?: string | null;
  paypalPayerId?: string | null;
  membershipSource?: MembershipSource | null;
};

export function normalizeMembershipStatus(input?: string | null): MembershipStatus {
  switch (input) {
    case "active_trial":
    case "active_paid":
    case "past_due":
    case "canceled":
      return input;
    default:
      return "inactive";
  }
}

export function isMembershipActive(user: { planStatus: string; membershipActiveUntil: Date | null }): boolean {
  const planActive = ACTIVE_MEMBERSHIP_STATUSES.has(normalizeMembershipStatus(user.planStatus));
  const creditActive = Boolean(user.membershipActiveUntil && user.membershipActiveUntil > new Date());
  return planActive || creditActive;
}

export async function applyMembershipStatus(
  userId: string,
  status: MembershipStatus,
  extras: MembershipUpdateExtras = {},
): Promise<void> {
  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { membershipActiveUntil: true },
  });
  const planActive = ACTIVE_MEMBERSHIP_STATUSES.has(normalizeMembershipStatus(status));
  const creditActive = Boolean(current?.membershipActiveUntil && current.membershipActiveUntil > new Date());

  const data: Prisma.UserUpdateInput = {
    planStatus: status,
    membershipStatus: planActive || creditActive ? "ACTIVE" : "INACTIVE",
  };
  if (Object.prototype.hasOwnProperty.call(extras, "membershipSource")) {
    data.membershipSource = extras.membershipSource ?? null;
  } else if (planActive) {
    data.membershipSource = "PAYPAL";
  }
  if (Object.prototype.hasOwnProperty.call(extras, "stripeCustomerId")) {
    data.stripeCustomerId = extras.stripeCustomerId ?? null;
  }
  if (Object.prototype.hasOwnProperty.call(extras, "stripeSubscriptionId")) {
    data.stripeSubscriptionId = extras.stripeSubscriptionId ?? null;
  }
  if (Object.prototype.hasOwnProperty.call(extras, "paypalSubscriptionId")) {
    data.paypalSubscriptionId = extras.paypalSubscriptionId ?? null;
  }
  if (Object.prototype.hasOwnProperty.call(extras, "paypalPayerId")) {
    data.paypalPayerId = extras.paypalPayerId ?? null;
  }
  await prisma.user.update({
    where: { id: userId },
    data,
  });
}

export async function findUserByMembershipIdentifiers(input: {
  userId?: string | null;
  email?: string | null;
  customerId?: string | null;
  subscriptionId?: string | null;
}): Promise<User | null> {
  if (input.userId) {
    const user = await prisma.user.findUnique({ where: { id: input.userId } });
    if (user) return user;
  }
  if (input.customerId) {
    const user = await prisma.user.findFirst({ where: { stripeCustomerId: input.customerId } });
    if (user) return user;
  }
  if (input.subscriptionId) {
    const user = await prisma.user.findFirst({ where: { stripeSubscriptionId: input.subscriptionId } });
    if (user) return user;
  }
  if (input.email) {
    const normalized = input.email.trim().toLowerCase();
    if (normalized.length) {
      const user = await prisma.user.findUnique({ where: { email: normalized } });
      if (user) return user;
    }
  }
  return null;
}
