#!/usr/bin/env ts-node

import { prisma, disconnectPrisma } from "../apps/backend/src/db/prisma";
import { downloadSelfieBytes } from "../apps/backend/src/services/selfieStorage.js";
import { verifySelfie } from "../apps/backend/src/services/selfieVerification.js";

async function runSelfieVerifier() {
  const pendingUsers = await prisma.user.findMany({
    where: { selfieStatus: "pending" },
  });
  for (const user of pendingUsers) {
    if (!user.selfieUrl) {
      continue;
    }
    try {
      const bytes = await downloadSelfieBytes(user.selfieUrl);
      const result = await verifySelfie({ image: bytes });

      const nextStatus =
        result.decision === "approve"
          ? "approved"
          : result.decision === "reject"
            ? "rejected"
            : "needs_manual_review";

      const updated = await prisma.user.updateMany({
        where: { id: user.id, selfieStatus: "pending" },
        data: {
          selfieStatus: nextStatus,
          selfieReviewReason: result.reason,
          selfieLastCheckedAt: new Date(),
        },
      });

      if (updated.count === 0) {
        console.log("[selfieVerifier] skipped (no longer pending)", user.id);
        continue;
      }

      if (nextStatus === "approved") {
        console.log("[selfieVerifier] approved", user.id);
      } else if (nextStatus === "rejected") {
        console.log("[selfieVerifier] rejected", user.id, result.reason);
      } else {
        console.log("[selfieVerifier] needs manual review", user.id, result.reason);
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
