import type { Request } from "express";

import { prisma } from "../db/prisma";

const REQUEST_GOD_MODE_CACHE_KEY = "__godModeEnabled";

function parseEmails(raw: string | undefined): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.length > 0);
}

const GOD_MODE_EMAIL_SET = new Set<string>([
  ...parseEmails(process.env.GOD_MODE_EMAILS),
  ...parseEmails(process.env.GOD_MODE_EMAIL),
]);

function normalizeEmail(email: string | null | undefined): string | null {
  if (typeof email !== "string") {
    return null;
  }
  const trimmed = email.trim().toLowerCase();
  return trimmed.length ? trimmed : null;
}

export function isGodModeEmail(email: string | null | undefined): boolean {
  const normalized = normalizeEmail(email);
  return normalized ? GOD_MODE_EMAIL_SET.has(normalized) : false;
}

export async function isGodModeUserId(userId: string | null | undefined): Promise<boolean> {
  if (!userId) {
    return false;
  }
  if (GOD_MODE_EMAIL_SET.size === 0) {
    return false;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  return isGodModeEmail(user?.email ?? null);
}

export async function isGodModeRequest(req: Request): Promise<boolean> {
  const cached = (req as Request & { [REQUEST_GOD_MODE_CACHE_KEY]?: unknown })[REQUEST_GOD_MODE_CACHE_KEY];
  if (typeof cached === "boolean") {
    return cached;
  }
  const enabled = await isGodModeUserId(req.user?.id);
  (req as Request & { [REQUEST_GOD_MODE_CACHE_KEY]?: boolean })[REQUEST_GOD_MODE_CACHE_KEY] = enabled;
  return enabled;
}

export async function seedGodModeUsers(): Promise<void> {
  if (GOD_MODE_EMAIL_SET.size === 0) {
    return;
  }

  const farFuture = new Date();
  farFuture.setFullYear(farFuture.getFullYear() + 10);
  const now = new Date();

  await prisma.user.updateMany({
    where: {
      email: {
        in: Array.from(GOD_MODE_EMAIL_SET),
      },
    },
    data: {
      verified: true,
      verifiedAt: now,
      intakeComplete: true,
      phoneVerified: true,
      phoneVerifiedAt: now,
      selfieStatus: "approved",
      selfieReviewReason: "manual_approved",
      selfieLastCheckedAt: now,
      launchMode: "IN_PILOT",
      launchCheckedAt: now,
      planStatus: "active_paid",
      membershipStatus: "ACTIVE",
      membershipSource: "PAYPAL",
      membershipActiveUntil: farFuture,
    },
  });
}
