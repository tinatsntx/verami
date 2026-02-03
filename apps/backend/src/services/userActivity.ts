import type { Request } from "express";
import { Prisma } from "@prisma/client";

import { prisma } from "../db/prisma";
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

export async function recordUserActivity(userId: string, req: Request): Promise<void> {
  if (!userId) return;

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
}
