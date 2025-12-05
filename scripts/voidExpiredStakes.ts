#!/usr/bin/env ts-node
import { prisma, disconnectPrisma } from "../apps/backend/src/db/prisma";
import { voidPaypalAuthorization } from "../apps/backend/src/services/paypalClient.js";
import { updateStakeStatusById } from "../apps/backend/src/services/stakeService.js";

async function run() {
  const now = new Date();
  const expiring = await prisma.stakeIntent.findMany({
    where: {
      provider: "paypal",
      status: { in: ["authorized", "pending_approval"] },
      authExpiresAt: { lte: now },
    },
    orderBy: { authExpiresAt: "asc" },
  });

  for (const stake of expiring) {
    try {
      if (stake.paypalAuthorizationId) {
        await voidPaypalAuthorization(stake.paypalAuthorizationId);
      }
      await updateStakeStatusById(stake.id, "expired");
      console.info("[stakes] auto-expired", {
        stakeId: stake.id,
        userId: stake.userId,
        authExpiresAt: stake.authExpiresAt,
        authorizationId: stake.paypalAuthorizationId,
      });
    } catch (error: any) {
      console.error("[stakes] auto-expire failed", {
        stakeId: stake.id,
        error: error?.message || error,
      });
    }
  }
}

run()
  .catch((err) => {
    console.error("[stakes] auto-expire fatal", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
