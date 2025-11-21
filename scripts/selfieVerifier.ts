#!/usr/bin/env ts-node
import sharp from "sharp";
import { promises as fs } from "fs";
import path from "path";

import { prisma, disconnectPrisma } from "../apps/backend/src/db/prisma";

type Decision = {
  outcome: "approved" | "rejected" | "pending";
  reason?: string;
};

async function basicSelfieChecks(filePath: string): Promise<Decision> {
  try {
    await fs.access(filePath);
  } catch {
    return { outcome: "rejected", reason: "file_missing" };
  }

  const image = sharp(filePath);
  const metadata = await image.metadata();
  if (!metadata.width || !metadata.height) {
    return { outcome: "rejected", reason: "invalid_image" };
  }
  if (metadata.width < 600 || metadata.height < 600) {
    return { outcome: "rejected", reason: "resolution_too_low" };
  }

  const stats = await image.stats();
  const r = stats.channels[0]?.mean ?? 0;
  const g = stats.channels[1]?.mean ?? 0;
  const b = stats.channels[2]?.mean ?? 0;
  const brightness = (r + g + b) / 3;

  if (brightness < 40) {
    return { outcome: "rejected", reason: "too_dark" };
  }
  if (brightness > 220) {
    return { outcome: "rejected", reason: "too_bright" };
  }

  const variance = stats.channels.reduce((sum, channel) => sum + (channel?.stdev ?? 0), 0) / stats.channels.length;
  if (variance < 20) {
    return { outcome: "rejected", reason: "low_contrast" };
  }

  return { outcome: "approved", reason: "auto_approved" };
}

async function runSelfieVerifier() {
  const pendingUsers = await prisma.user.findMany({
    where: { selfieStatus: "pending" },
  });
  for (const user of pendingUsers) {
    if (!user.selfieUrl) {
      continue;
    }
    try {
      const decision = await basicSelfieChecks(user.selfieUrl);
      if (decision.outcome === "approved") {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            selfieStatus: "approved",
            selfieReviewReason: decision.reason,
            selfieLastCheckedAt: new Date(),
          },
        });
        console.log("[selfieVerifier] approved", user.id);
      } else if (decision.outcome === "rejected") {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            selfieStatus: "rejected",
            selfieReviewReason: decision.reason ?? "auto_rejected",
            selfieLastCheckedAt: new Date(),
          },
        });
        console.log("[selfieVerifier] rejected", user.id, decision.reason);
      } else {
        await prisma.user.update({
          where: { id: user.id },
          data: {
            selfieReviewReason: decision.reason ?? "needs_manual_review",
            selfieLastCheckedAt: new Date(),
          },
        });
      }
    } catch (error: any) {
      console.error("[selfieVerifier] error processing", user.id, error?.message || error);
    }
  }
}

runSelfieVerifier()
  .catch((error) => {
    console.error("[selfieVerifier] fatal", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
