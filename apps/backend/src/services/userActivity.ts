import type { Request } from "express";
import { Prisma } from "../prismaClient";

import { prisma } from "../db/prisma";
import { isUuidLike } from "../lib/isUuidLike";
import { getRequestIp } from "./requestIp";

const startOfUtcDay = (value = new Date()): Date => {
  const day = new Date(value);
  day.setUTCHours(0, 0, 0, 0);
  return day;
};

const normalizeUserAgent = (req: Request): string | null => {
  const header = req.headers["user-agent"];
  if (typeof header !== "string") return null;
  const trimmed = header.trim();
  return trimmed.length ? trimmed : null;
};

function isActivityStorageUnavailableError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2021") {
      const table = String(error.meta?.table ?? "").toLowerCase();
      return !table || table.includes("useractivityday");
    }
    if (error.code === "P2022") {
      const column = String(error.meta?.column ?? "").toLowerCase();
      return !column || column.includes("lastactivity");
    }
  }
  if (error instanceof Prisma.PrismaClientUnknownRequestError) {
    const message = String(error.message ?? "").toLowerCase();
    return message.includes("database_url") || message.includes("useractivityday");
  }
  const message = String((error as { message?: string } | null)?.message ?? "").toLowerCase();
  return message.includes("database_url");
}

export async function recordUserActivity(userId: string, req: Request): Promise<void> {
  if (!userId || !isUuidLike(userId)) return;

  const activityDelegate = prisma.userActivityDay;
  const userDelegate = prisma.user;
  if (!activityDelegate || typeof activityDelegate.createMany !== "function" || !userDelegate) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("UserActivityDay model is unavailable in Prisma client.");
    }
    return;
  }

  const day = startOfUtcDay();
  const ip = getRequestIp(req);
  const userAgent = normalizeUserAgent(req);

  const userUpdate: Prisma.UserUpdateInput = {};
  if (ip) {
    userUpdate.lastActivityIp = ip;
  }
  if (userAgent) {
    userUpdate.lastActivityUserAgent = userAgent;
  }

  try {
    await Promise.all([
      activityDelegate.createMany({
        data: [{ userId, day }],
        skipDuplicates: true,
      }),
      Object.keys(userUpdate).length
        ? userDelegate.updateMany({
            where: { id: userId },
            data: userUpdate,
          })
        : Promise.resolve(),
    ]);
  } catch (error) {
    if (process.env.NODE_ENV !== "production" && isActivityStorageUnavailableError(error)) {
      return;
    }
    throw error;
  }
}
