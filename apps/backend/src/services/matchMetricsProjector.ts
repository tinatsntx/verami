import type { DomainEvent, PrismaClient } from "../prismaClient";

import { prisma } from "../db/prisma";
import { isUuidLike } from "../lib/isUuidLike";
import { DOMAIN_EVENT_TYPES } from "./domainEvents";
import { refreshProjectedMatchMetrics } from "./matchOperatingMetrics";

type ProjectorDeps = {
  db?: PrismaClient;
  refresh?: typeof refreshProjectedMatchMetrics;
};

export type MatchMetricsProjectionResult = {
  userIds: string[];
  refreshSystem: boolean;
  skipped: boolean;
};

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function asUserIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return Array.from(
    new Set(
      value.filter((entry): entry is string => typeof entry === "string" && isUuidLike(entry)),
    ),
  );
}

async function resolveStakeParticipants(db: PrismaClient, stakeId: string): Promise<string[]> {
  const stake = await db.dateStake.findUnique({
    where: { id: stakeId },
    select: {
      initiatorId: true,
      counterpartId: true,
    },
  });

  if (!stake) {
    return [];
  }

  return Array.from(
    new Set([stake.initiatorId, stake.counterpartId].filter((value): value is string => isUuidLike(value))),
  );
}

export async function projectMatchMetricsEvent(
  event: Pick<DomainEvent, "type" | "aggregateId" | "payload">,
  deps: ProjectorDeps = {},
): Promise<MatchMetricsProjectionResult> {
  const db = deps.db ?? prisma;
  const refresh = deps.refresh ?? refreshProjectedMatchMetrics;
  const payload = asRecord(event.payload);
  let userIds: string[] = [];
  let refreshSystem = false;

  switch (event.type) {
    case DOMAIN_EVENT_TYPES.matchChatOpened:
      userIds = asUserIds(payload.userIds);
      refreshSystem = true;
      break;
    case DOMAIN_EVENT_TYPES.messageReceived: {
      const senderId = asString(payload.senderId);
      userIds = senderId && isUuidLike(senderId) ? [senderId] : [];
      refreshSystem = true;
      break;
    }
    case DOMAIN_EVENT_TYPES.matchFeedbackRecorded:
      refreshSystem = true;
      break;
    case DOMAIN_EVENT_TYPES.stakeStatusChanged: {
      refreshSystem = true;
      const participantIds = asUserIds(payload.userIds);
      userIds = participantIds.length
        ? participantIds
        : await resolveStakeParticipants(db, asString(payload.stakeId) ?? event.aggregateId);
      break;
    }
    case DOMAIN_EVENT_TYPES.userVerificationUpdated:
      refreshSystem = true;
      break;
    default:
      return {
        userIds: [],
        refreshSystem: false,
        skipped: true,
      };
  }

  await refresh({
    userIds,
    refreshSystem,
  });

  return {
    userIds,
    refreshSystem,
    skipped: false,
  };
}
