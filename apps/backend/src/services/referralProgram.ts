import { Prisma, type CreditType, type MembershipSource, type Referral, type ReferralConfig, type User } from "../prismaClient";

import { launchGateConfig } from "../config/launchGate";
import { prisma } from "../db/prisma";
import { normalizeRiskFlags } from "./launchRisk";
import { ACTIVE_MEMBERSHIP_STATUSES, isMembershipActive, normalizeMembershipStatus } from "./membershipService";

type AcceptedUser = Pick<
  User,
  "intakeComplete" | "phoneVerified" | "selfieStatus" | "launchMode" | "inviteConsumedAt" | "inviteId"
>;
const isProduction = process.env.NODE_ENV === "production";
const REFERRAL_CREDITS_ENABLED = process.env.REFERRAL_CREDITS_ENABLED === "1";

const DEFAULT_REFERRAL_CONFIG: Omit<ReferralConfig, "updatedAt" | "updatedByAdminId"> = {
  regionKey: launchGateConfig.pilotRegionKey,
  foundingMonths: 2,
  referralMonths: 1,
  annualReferralCap: 6,
  minActiveDays: 2,
  minMessages: 1,
};

const normalizeRegionKey = (regionKey?: string | null): string => {
  const key = (regionKey ?? launchGateConfig.pilotRegionKey).trim().toLowerCase();
  return key.length ? key : launchGateConfig.pilotRegionKey;
};

const addMonths = (value: Date, months: number): Date => {
  const next = new Date(value);
  next.setMonth(next.getMonth() + months);
  return next;
};

const resolveActiveUntil = (current: Date | null, months: number, now: Date): Date | null => {
  const base = current && current > now ? current : now;
  const updated = addMonths(base, months);
  return updated > now ? updated : null;
};

const hasActivePlan = (planStatus: string): boolean => {
  return ACTIVE_MEMBERSHIP_STATUSES.has(normalizeMembershipStatus(planStatus));
};

const hasDelegateMethod = (delegate: unknown, method: string): boolean => {
  return Boolean(delegate && typeof (delegate as Record<string, unknown>)[method] === "function");
};

export async function ensureReferralConfig(regionKey?: string | null): Promise<ReferralConfig> {
  const key = normalizeRegionKey(regionKey);
  const delegate = prisma?.referralConfig;
  const canFind = typeof delegate?.findUnique === "function";
  const canCreate = typeof delegate?.create === "function";
  if (!canFind || !canCreate) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("ReferralConfig model is unavailable in Prisma client.");
    }
    return {
      ...DEFAULT_REFERRAL_CONFIG,
      regionKey: key,
      updatedAt: new Date(),
      updatedByAdminId: null,
    };
  }

  const existing = await delegate.findUnique({ where: { regionKey: key } });
  if (existing) return existing;

  try {
    return await delegate.create({
      data: {
        ...DEFAULT_REFERRAL_CONFIG,
        regionKey: key,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const fallback = await delegate.findUnique({ where: { regionKey: key } });
      if (fallback) return fallback;
    }
    throw error;
  }
}

export async function getReferralConfig(regionKey?: string | null): Promise<ReferralConfig> {
  return ensureReferralConfig(regionKey);
}

export function isUserAccepted(user: AcceptedUser): boolean {
  const hasInvite = Boolean(user.inviteConsumedAt && user.inviteId);
  return Boolean(
    user.intakeComplete &&
      user.phoneVerified &&
      user.selfieStatus === "approved" &&
      (user.launchMode === "IN_PILOT" || hasInvite),
  );
}

export async function applyMembershipCredit(params: {
  userId: string;
  months: number;
  source: MembershipSource;
  type: CreditType;
  metadata?: Prisma.InputJsonValue | null;
  dedupeKey?: string | null;
}): Promise<Date | null> {
  const { userId, months, source, type, metadata, dedupeKey } = params;
  const now = new Date();
  if (!hasDelegateMethod(prisma.creditLedger, "create")) {
    if (isProduction) {
      throw new Error("CreditLedger model is unavailable in Prisma client.");
    }
    console.warn("[referrals] credit ledger unavailable, skipping credit");
    return null;
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { membershipActiveUntil: true, membershipStatus: true, planStatus: true },
      });
      if (!user) {
        throw new Error("user_not_found");
      }

      const updatedUntil = resolveActiveUntil(user.membershipActiveUntil, months, now);
      const active = isMembershipActive({
        planStatus: user.planStatus,
        membershipActiveUntil: updatedUntil,
      });

      const data: Prisma.UserUpdateInput = {
        membershipActiveUntil: updatedUntil,
        membershipStatus: active ? "ACTIVE" : "INACTIVE",
      };
      if (months > 0) {
        data.membershipSource = source;
      }

      await tx.user.update({
        where: { id: userId },
        data,
      });

      await tx.creditLedger.create({
        data: {
          userId,
          type,
          months,
          metadata: metadata ?? undefined,
          dedupeKey: dedupeKey ?? undefined,
        },
      });

      return updatedUntil;
    });
  } catch (error) {
    if (dedupeKey && isDedupeKeyConflict(error)) {
      const existingUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { membershipActiveUntil: true },
      });
      return existingUser?.membershipActiveUntil ?? null;
    }
    throw error;
  }
}

function isDedupeKeyConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return false;
  }
  const target = error.meta?.target;
  if (Array.isArray(target)) {
    return target.some((value) => String(value).includes("dedupe_key"));
  }
  return typeof target === "string" && target.includes("dedupe_key");
}

export async function maybeHandleAcceptedUser(userId: string, regionKey?: string | null): Promise<void> {
  if (!hasDelegateMethod(prisma.referral, "updateMany")) {
    if (isProduction) {
      throw new Error("Referral model is unavailable in Prisma client.");
    }
    return;
  }

  if (REFERRAL_CREDITS_ENABLED && !hasDelegateMethod(prisma.creditLedger, "create")) {
    if (isProduction) {
      throw new Error("Referral models are unavailable in Prisma client.");
    }
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      intakeComplete: true,
      phoneVerified: true,
      selfieStatus: true,
      launchMode: true,
      inviteConsumedAt: true,
      inviteId: true,
      planStatus: true,
    },
  });
  if (!user || !isUserAccepted(user)) {
    return;
  }

  const config = await getReferralConfig(regionKey);

  if (REFERRAL_CREDITS_ENABLED && config.foundingMonths > 0) {
    await applyMembershipCredit({
      userId,
      months: config.foundingMonths,
      source: "FOUNDING",
      type: "FOUNDING",
      metadata: { reason: "accepted_user" },
      dedupeKey: `founding:${userId}`,
    });
  }

  await prisma.referral.updateMany({
    where: { referredUserId: userId, status: "PENDING" },
    data: { status: "ACCEPTED" },
  });

  await evaluateReferralQualificationForUser(userId, config);
}

export async function evaluateReferralQualificationForUser(
  referredUserId: string,
  config?: ReferralConfig,
): Promise<void> {
  if (!hasDelegateMethod(prisma.referral, "findUnique")) {
    if (isProduction) {
      throw new Error("Referral model is unavailable in Prisma client.");
    }
    return;
  }

  const referral = await prisma.referral.findUnique({
    where: { referredUserId },
  });
  if (!referral || referral.status !== "ACCEPTED") {
    return;
  }

  const settings = config ?? (await getReferralConfig());
  const qualifies = await isReferralQualified(referredUserId, settings);
  if (!qualifies) {
    return;
  }

  await finalizeReferralQualification(referral, settings);
}

export async function finalizeReferralQualification(
  referral: Referral,
  config: ReferralConfig,
): Promise<void> {
  if (referral.status !== "ACCEPTED") {
    return;
  }

  if (!REFERRAL_CREDITS_ENABLED) {
    await prisma.referral.updateMany({
      where: { id: referral.id, status: "ACCEPTED" },
      data: { status: "QUALIFIED", qualifiedAt: new Date() },
    });
    return;
  }

  if (!hasDelegateMethod(prisma.creditLedger, "create")) {
    if (isProduction) {
      throw new Error("CreditLedger model is unavailable in Prisma client.");
    }
    return;
  }

  const [referrer, referred] = await Promise.all([
    prisma.user.findUnique({
      where: { id: referral.referrerUserId },
      select: {
        id: true,
        planStatus: true,
        membershipActiveUntil: true,
        lastActivityIp: true,
        lastActivityUserAgent: true,
        phone: true,
        phoneNumber: true,
        launchRiskFlags: true,
      },
    }),
    prisma.user.findUnique({
      where: { id: referral.referredUserId },
      select: {
        id: true,
        lastActivityIp: true,
        lastActivityUserAgent: true,
        phone: true,
        phoneNumber: true,
        launchRiskFlags: true,
      },
    }),
  ]);

  if (!referrer || !referred) {
    return;
  }

  const riskFlags = normalizeRiskFlags(referrer.launchRiskFlags).concat(
    normalizeRiskFlags(referred.launchRiskFlags),
  );

  const sameIp =
    referrer.lastActivityIp &&
    referred.lastActivityIp &&
    referrer.lastActivityIp === referred.lastActivityIp;
  const sameUa =
    referrer.lastActivityUserAgent &&
    referred.lastActivityUserAgent &&
    referrer.lastActivityUserAgent === referred.lastActivityUserAgent;
  const samePhone =
    (referrer.phone && referred.phone && referrer.phone === referred.phone) ||
    (referrer.phoneNumber && referred.phoneNumber && referrer.phoneNumber === referred.phoneNumber);

  if (sameIp || sameUa || samePhone || riskFlags.includes("GPS_IP_MISMATCH")) {
    await prisma.referral.update({
      where: { id: referral.id },
      data: { status: "REVOKED" },
    });
    console.warn("[referrals] blocked credit due to risk", {
      referralId: referral.id,
      referrerUserId: referral.referrerUserId,
      referredUserId: referral.referredUserId,
      sameIp,
      sameUa,
      samePhone,
      riskFlags,
    });
    return;
  }

  const capRemaining = await getReferralCapRemaining(referrer.id, config);
  const creditMonths = Math.max(0, Math.min(config.referralMonths, capRemaining));

  await prisma.$transaction(async (tx) => {
    const updated = await tx.referral.updateMany({
      where: { id: referral.id, status: "ACCEPTED" },
      data: { status: "QUALIFIED", qualifiedAt: new Date() },
    });
    if (updated.count === 0) {
      return;
    }

    if (creditMonths <= 0) {
      console.info("[referrals] cap reached, skipping credit", {
        referralId: referral.id,
        referrerUserId: referral.referrerUserId,
        capRemaining,
      });
      return;
    }

    const now = new Date();
    const referrerRecord = await tx.user.findUnique({
      where: { id: referrer.id },
      select: { membershipActiveUntil: true, planStatus: true },
    });
    if (!referrerRecord) {
      return;
    }

    const updatedUntil = resolveActiveUntil(referrerRecord.membershipActiveUntil, creditMonths, now);
    const active = isMembershipActive({
      planStatus: referrerRecord.planStatus,
      membershipActiveUntil: updatedUntil,
    });

    await tx.user.update({
      where: { id: referrer.id },
      data: {
        membershipActiveUntil: updatedUntil,
        membershipStatus: active ? "ACTIVE" : "INACTIVE",
        membershipSource: "REFERRAL",
      },
    });

    await tx.creditLedger.create({
      data: {
        userId: referrer.id,
        type: "REFERRAL",
        months: creditMonths,
        metadata: {
          referralId: referral.id,
          referredUserId: referral.referredUserId,
        },
      },
    });
  });
}

export async function isReferralQualified(userId: string, config: ReferralConfig): Promise<boolean> {
  const userPromise = prisma.user.findUnique({
    where: { id: userId },
    select: { planStatus: true, membershipActiveUntil: true },
  });
  const activityDelegate = prisma.userActivityDay;
  const messageDelegate = prisma.matchMessage;
  const activeDaysPromise = hasDelegateMethod(activityDelegate, "count")
    ? activityDelegate.count({ where: { userId } })
    : Promise.resolve(0);
  const messageCountPromise = hasDelegateMethod(messageDelegate, "count")
    ? messageDelegate.count({ where: { senderId: userId } })
    : Promise.resolve(0);

  const [user, activeDays, messageCount] = await Promise.all([
    userPromise,
    activeDaysPromise,
    messageCountPromise,
  ]);

  if (!user) return false;

  const meetsActiveDays = activeDays >= config.minActiveDays;
  const meetsMessages = messageCount >= config.minMessages;
  const isPaying = hasActivePlan(user.planStatus) || isMembershipActive(user);

  return meetsActiveDays || meetsMessages || isPaying;
}

export async function getReferralCapRemaining(userId: string, config?: ReferralConfig): Promise<number> {
  if (!hasDelegateMethod(prisma.creditLedger, "aggregate")) {
    if (isProduction) {
      throw new Error("CreditLedger model is unavailable in Prisma client.");
    }
    return 0;
  }

  const settings = config ?? (await getReferralConfig());
  const start = new Date();
  start.setFullYear(start.getFullYear() - 1);

  const credits = await prisma.creditLedger.aggregate({
    where: { userId, type: "REFERRAL", createdAt: { gte: start } },
    _sum: { months: true },
  });

  const used = credits._sum.months ?? 0;
  return Math.max(0, settings.annualReferralCap - used);
}

export async function evaluatePendingReferrals(regionKey?: string | null): Promise<void> {
  if (!hasDelegateMethod(prisma.referral, "findMany")) {
    if (isProduction) {
      throw new Error("Referral model is unavailable in Prisma client.");
    }
    return;
  }

  const config = await getReferralConfig(regionKey);
  const pending = await prisma.referral.findMany({
    where: { status: "ACCEPTED" },
  });

  for (const referral of pending) {
    const qualifies = await isReferralQualified(referral.referredUserId, config);
    if (!qualifies) continue;
    await finalizeReferralQualification(referral, config);
  }
}
