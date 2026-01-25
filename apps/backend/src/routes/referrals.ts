import crypto from "crypto";
import { Router } from "express";

import { prisma } from "../db/prisma";
import { asyncHandler } from "../middleware/errors";
import {
  getReferralCapRemaining,
  getReferralConfig,
  isUserAccepted,
} from "../services/referralProgram";
import { hashInviteToken } from "../services/inviteService";

export const router = Router();

const resolveAppUrl = (): string => {
  const fallback = "https://intake.verami.app";
  const base = (
    process.env.INTAKE_APP_URL ||
    process.env.PUBLIC_BASE_URL ||
    process.env.FRONTEND_URL ||
    process.env.APP_URL ||
    fallback
  ).trim();
  const normalized = base.replace(/\/+$/, "");
  if (/^https?:\/\/api\./i.test(normalized)) {
    return fallback;
  }
  if (/^https?:\/\/(www\.)?verami\.app/i.test(normalized) && !normalized.includes("intake")) {
    return fallback;
  }
  return normalized;
};

const buildInviteUrl = (token: string): string => {
  return `${resolveAppUrl()}/launch-gate?src=referral&invite=${encodeURIComponent(token)}`;
};

const generateInviteToken = (): string => {
  return crypto.randomBytes(16).toString("base64url");
};

const hasDelegateMethod = (delegate: unknown, method: string): boolean => {
  return Boolean(delegate && typeof (delegate as Record<string, unknown>)[method] === "function");
};

const ensureInviteForUser = async (userId: string) => {
  if (!hasDelegateMethod(prisma.invite, "findFirst") || !hasDelegateMethod(prisma.invite, "create")) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("Invite model is unavailable in Prisma client.");
    }
    return null;
  }

  const existing = await prisma.invite.findFirst({
    where: { referrerUserId: userId, revokedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (existing) {
    return existing;
  }

  const rawToken = generateInviteToken();
  const invite = await prisma.invite.create({
    data: {
      tokenHash: hashInviteToken(rawToken),
      referrerUserId: userId,
    },
  });

  return invite;
};

router.get(
  "/me",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        intakeComplete: true,
        phoneVerified: true,
        selfieStatus: true,
        launchMode: true,
        inviteConsumedAt: true,
        inviteId: true,
        membershipActiveUntil: true,
        membershipStatus: true,
      },
    });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }

    const config = await getReferralConfig();
    const accepted = isUserAccepted(user);

    const referralDelegate = prisma.referral;
    const creditDelegate = prisma.creditLedger;
    const counts = hasDelegateMethod(referralDelegate, "count")
      ? await Promise.all([
          referralDelegate.count({ where: { referrerUserId: userId, status: "PENDING" } }),
          referralDelegate.count({ where: { referrerUserId: userId, status: "ACCEPTED" } }),
          referralDelegate.count({ where: { referrerUserId: userId, status: "QUALIFIED" } }),
          referralDelegate.count({ where: { referrerUserId: userId, status: "REVOKED" } }),
        ])
      : [0, 0, 0, 0];

    const creditTotals = hasDelegateMethod(creditDelegate, "aggregate")
      ? await creditDelegate.aggregate({
          where: { userId, type: { in: ["FOUNDING", "REFERRAL"] } },
          _sum: { months: true },
        })
      : { _sum: { months: 0 } };

    const invite = await ensureInviteForUser(userId);
    const inviteToken = invite?.tokenHash ?? null;
    const inviteUrl = inviteToken ? buildInviteUrl(inviteToken) : null;

    res.json({
      ok: true,
      accepted,
      membershipActiveUntil: user.membershipActiveUntil ? user.membershipActiveUntil.toISOString() : null,
      membershipStatus: user.membershipStatus,
      counts: {
        pending: counts[0],
        accepted: counts[1],
        qualified: counts[2],
        revoked: counts[3],
      },
      monthsEarned: creditTotals._sum.months ?? 0,
      capRemaining: await getReferralCapRemaining(userId, config),
      config: {
        foundingMonths: config.foundingMonths,
        referralMonths: config.referralMonths,
        annualReferralCap: config.annualReferralCap,
      },
      inviteToken,
      inviteUrl,
    });
  }),
);

router.post(
  "/create-invite",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }

    const invite = await ensureInviteForUser(userId);
    if (!invite) {
      return res.status(500).json({ ok: false, error: "invite_unavailable" });
    }

    const inviteToken = invite.tokenHash;
    const inviteUrl = buildInviteUrl(inviteToken);
    res.json({ ok: true, inviteId: invite.id, inviteToken, inviteUrl });
  }),
);
