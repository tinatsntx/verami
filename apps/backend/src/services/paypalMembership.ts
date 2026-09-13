import { deriveMembershipFromPaypalDetail } from './paypalSubscriptionService.js';
import type { MembershipSource } from '../prismaClient';
import { prisma } from '../db/prisma';
import { AppError } from '../middleware/errors';
import { fetchPaypalSubscription } from './paypalClient.js';
import { applyMembershipStatus, normalizeMembershipStatus } from './membershipService';
import { resolveMembershipTier, resolveMembershipSourceFromPlan, type MembershipTier } from './membershipTier';

export async function readPaypalMembership(authUserId: string) {
    const user = await prisma.user.findUnique({ where: { id: authUserId } });
    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", "Account unavailable.");
    }

    const subscriptionId = user.paypalSubscriptionId;
    let subscriptionPayload: {
      id: string;
      status: string | null;
      planId: string | null;
      payerId: string | null;
      nextBillingTime: Date | string | null;
      tier: MembershipTier;
      membershipSource: MembershipSource | null;
    } | null = null;

    let planStatus = normalizeMembershipStatus(user.planStatus);
    let membershipSource: MembershipSource | null = user.membershipSource ?? null;
    let membershipTier = resolveMembershipTier({
      planStatus,
      membershipActiveUntil: user.membershipActiveUntil,
      membershipSource,
      paypalPlanId: null,
    });

    if (subscriptionId) {
      const existing = await prisma.paypalSubscription.findUnique({ where: { subscriptionId } });
      if (existing && existing.userId !== authUserId) throw new AppError(403, "SUBSCRIPTION_UNAVAILABLE");
      if (existing) {
        membershipTier = resolveMembershipTier({
          planStatus,
          membershipActiveUntil: user.membershipActiveUntil,
          membershipSource,
          paypalPlanId: existing.planId,
        });
        subscriptionPayload = {
          id: existing.subscriptionId,
          status: existing.status,
          planId: existing.planId ?? null,
          payerId: existing.payerId ?? null,
          nextBillingTime: existing.nextBillingTime ?? null,
          tier: membershipTier,
          membershipSource,
        };
      }
    }

    let refreshStatus = subscriptionId ? "current" : "not_applicable";
    if (subscriptionId) {
      try {
        const details = await fetchPaypalSubscription(subscriptionId, AbortSignal.timeout(8000));
        if (details.custom_id && details.custom_id !== user.id) throw new Error("Subscription owner mismatch");
        const membership = deriveMembershipFromPaypalDetail(details);
        membershipSource = resolveMembershipSourceFromPlan(details.plan_id, membership.planStatus);

        await prisma.paypalSubscription.upsert({
          where: { subscriptionId },
          create: {
            userId: user.id,
            subscriptionId,
            payerId: details.subscriber?.payer_id ?? null,
            status: details.status,
            planId: details.plan_id,
            nextBillingTime: membership.nextBillingTime,
            raw: details as any,
          },
          update: {
            payerId: details.subscriber?.payer_id ?? null,
            status: details.status,
            planId: details.plan_id,
            nextBillingTime: membership.nextBillingTime,
            raw: details as any,
          },
        });

        await applyMembershipStatus(user.id, membership.planStatus, {
          paypalSubscriptionId: subscriptionId,
          paypalPayerId: details.subscriber?.payer_id ?? null,
          membershipSource,
        });

        planStatus = membership.planStatus;
        membershipTier = resolveMembershipTier({
          planStatus,
          membershipActiveUntil: membership.nextBillingTime ?? user.membershipActiveUntil,
          membershipSource,
          paypalPlanId: details.plan_id,
        });
        subscriptionPayload = {
          id: subscriptionId,
          payerId: details.subscriber?.payer_id ?? null,
          status: details.status,
          planId: details.plan_id ?? null,
          nextBillingTime: membership.nextBillingTime ?? null,
          tier: membershipTier,
          membershipSource,
        };
      } catch {
        refreshStatus = "unavailable";
        console.warn("[membership] provider refresh unavailable");
      }
    }

    const subscription = subscriptionPayload
      ? {
          id: subscriptionPayload.id,
          status: subscriptionPayload.status ?? "",
          planId: subscriptionPayload.planId ?? null,
          payerId: subscriptionPayload.payerId ?? null,
          nextBillingTime: subscriptionPayload.nextBillingTime
            ? new Date(subscriptionPayload.nextBillingTime).toISOString()
            : null,
          tier: subscriptionPayload.tier,
          membershipSource: subscriptionPayload.membershipSource,
        }
      : null;

    const payload = {
      ok: true,
      membership: {
        planStatus,
        tier: membershipTier,
        membershipSource,
        subscription,
      },
    };

    return { ...payload, refreshStatus, expiresAt: user.membershipActiveUntil?.toISOString() ?? null, hasSubscription: Boolean(subscriptionId), hasStripeSubscription: Boolean(user.stripeSubscriptionId), statusKnown: refreshStatus === "current" || ["inactive", "active_trial", "active_paid", "past_due", "canceled"].includes(user.planStatus) };
}
