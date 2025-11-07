import { prisma } from "../lib/prisma";
import { createLogger } from "../lib/logger";

const logger = createLogger("verami-notify");

export type NudgeWindow = "12h" | "2h";

export async function sendMatchNudge(matchId: string, window: NudgeWindow) {
  const action = `match.nudge.${window}`;
  const alreadySent = await prisma.auditLog.findFirst({
    where: {
      action,
      metadata: {
        equals: { matchId }
      }
    }
  });
  if (alreadySent) return;

  await prisma.auditLog.create({
    data: {
      action,
      metadata: { matchId }
    }
  });

  logger.info({ matchId, window }, "dispatching nudge");
}
