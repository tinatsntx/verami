import type { Prisma } from "../prismaClient";

import { getMatchRankingExperimentKey } from "../config/flags";
import { isUuidLike } from "../lib/isUuidLike";
import { recordExperimentOutcome, resolveExperimentContext } from "./experimentService";

export async function recordMatchRankingOutcomeForUsers(params: {
  userIds: Array<string | null | undefined>;
  type: string;
  meta?: Prisma.InputJsonValue | null;
  requestId?: string | null;
}): Promise<void> {
  const uniqueUserIds = Array.from(
    new Set(
      params.userIds.filter((value): value is string => isUuidLike(value)),
    ),
  );

  if (!uniqueUserIds.length) {
    return;
  }

  const experimentKey = getMatchRankingExperimentKey();
  await Promise.all(
    uniqueUserIds.map(async (userId) => {
      const experiment = await resolveExperimentContext({
        userId,
        key: experimentKey,
        requestId: params.requestId ?? null,
      });
      await recordExperimentOutcome({
        experimentId: experiment.experimentId,
        userId,
        variant: experiment.variant,
        type: params.type,
        meta: params.meta ?? undefined,
        requestId: params.requestId ?? null,
      });
    }),
  );
}
