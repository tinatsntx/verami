import { prisma } from "../lib/prisma";
import { processModerationEvent } from "./moderationService";

export async function blockUser(blockerId: string, blockedId: string, reason?: string) {
  if (blockerId === blockedId) {
    throw new Error("Cannot block yourself");
  }

  await prisma.userBlock.upsert({
    where: {
      blockerId_blockedId: {
        blockerId,
        blockedId
      }
    },
    update: {
      reason: reason?.slice(0, 280)
    },
    create: {
      blockerId,
      blockedId,
      reason: reason?.slice(0, 280)
    }
  });

  await processModerationEvent({
    userId: blockedId,
    reporterId: blockerId,
    type: "block",
    text: reason
  });

  return { blockedId };
}

export async function unblockUser(blockerId: string, blockedId: string) {
  await prisma.userBlock.deleteMany({
    where: { blockerId, blockedId }
  });
  return { blockedId };
}

export async function isPairBlocked(userA: string, userB: string) {
  const record = await prisma.userBlock.findFirst({
    where: {
      OR: [
        { blockerId: userA, blockedId: userB },
        { blockerId: userB, blockedId: userA }
      ]
    },
    select: { blockerId: true }
  });
  return Boolean(record);
}
