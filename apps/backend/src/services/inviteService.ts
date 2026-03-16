import crypto from "crypto";
import { Prisma } from "../prismaClient";
import { prisma } from "../db/prisma";

export type InviteValidationResult = {
  valid: boolean;
  reason?: string | null;
  inviteId?: string | null;
  maxUses?: number | null;
  campaign?: {
    id: string;
    name: string;
    source: string;
    maxUses?: number | null;
    expiresAt?: Date | null;
  } | null;
};

const normalizeToken = (token: string): string => token.trim();

export const hashInviteToken = (token: string): string => {
  return crypto.createHash("sha256").update(normalizeToken(token)).digest("hex");
};

const HASH_PATTERN = /^[a-f0-9]{64}$/i;

export const resolveInviteTokenHash = (token: string): string => {
  const normalized = normalizeToken(token);
  if (HASH_PATTERN.test(normalized)) {
    return normalized.toLowerCase();
  }
  return hashInviteToken(normalized);
};

const resolveMaxUses = (invite: { maxUses: number | null; campaign?: { maxUses: number | null } | null }) => {
  return invite.maxUses ?? invite.campaign?.maxUses ?? null;
};

const evaluateInvite = (
  invite: {
    id: string;
    revokedAt: Date | null;
    expiresAt: Date | null;
    usesCount: number;
    maxUses: number | null;
    campaign?: { id: string; name: string; source: string; maxUses: number | null; expiresAt: Date | null } | null;
  } | null,
  now = new Date(),
): InviteValidationResult => {
  if (!invite) return { valid: false, reason: "not_found" };
  if (invite.revokedAt) return { valid: false, reason: "revoked" };
  if (invite.expiresAt && invite.expiresAt <= now) return { valid: false, reason: "expired" };
  const maxUses = resolveMaxUses(invite);
  if (typeof maxUses === "number" && invite.usesCount >= maxUses) {
    return { valid: false, reason: "exhausted" };
  }
  return {
    valid: true,
    reason: null,
    inviteId: invite.id,
    maxUses,
    campaign: invite.campaign
      ? {
          id: invite.campaign.id,
          name: invite.campaign.name,
          source: invite.campaign.source,
          maxUses: invite.campaign.maxUses,
          expiresAt: invite.campaign.expiresAt,
        }
      : null,
  };
};

export async function validateInviteToken(token: string): Promise<InviteValidationResult> {
  const invite = await prisma.invite.findUnique({
    where: { tokenHash: resolveInviteTokenHash(token) },
    include: { campaign: true },
  });
  return evaluateInvite(invite);
}

export async function consumeInviteToken(token: string, userId: string): Promise<InviteValidationResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, inviteId: true, inviteConsumedAt: true },
  });
  if (!user) {
    return { valid: false, reason: "user_not_found" };
  }
  if (user.inviteConsumedAt && user.inviteId) {
    return { valid: true, reason: null, inviteId: user.inviteId };
  }

  const invite = await prisma.invite.findUnique({
    where: { tokenHash: resolveInviteTokenHash(token) },
    include: { campaign: true },
  });
  const evaluation = evaluateInvite(invite);
  if (!evaluation.valid || !invite) {
    return evaluation;
  }

  const now = new Date();
  const maxUses = resolveMaxUses(invite);

  try {
    await prisma.$transaction(async (tx) => {
      const where: Parameters<typeof tx.invite.updateMany>[0]["where"] = {
        id: invite.id,
        revokedAt: null,
      };
      if (invite.expiresAt) {
        where.expiresAt = { gt: now };
      }
      if (typeof maxUses === "number") {
        where.usesCount = { lt: maxUses };
      }

      const updated = await tx.invite.updateMany({
        where,
        data: { usesCount: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new Error("invite_exhausted");
      }

      await tx.user.update({
        where: { id: userId },
        data: {
          inviteId: invite.id,
          inviteConsumedAt: now,
        },
      });

      if (invite.referrerUserId && invite.referrerUserId !== userId) {
        try {
          await tx.referral.create({
            data: {
              referrerUserId: invite.referrerUserId,
              referredUserId: userId,
              inviteId: invite.id,
              status: "PENDING",
            },
          });
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
            // Referral already exists; ignore.
          } else {
            throw error;
          }
        }
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message === "invite_exhausted") {
      return { valid: false, reason: "exhausted" };
    }
    throw error;
  }

  return evaluation;
}
