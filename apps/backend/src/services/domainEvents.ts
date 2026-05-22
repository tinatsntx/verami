import type { Prisma, PrismaClient } from "../prismaClient";

import { prisma } from "../db/prisma";

export const DOMAIN_EVENT_TYPES = {
  userVerificationUpdated: "user.verification.updated",
  matchCreated: "match.created",
  matchChatOpened: "match.chat.opened",
  matchFeedbackRecorded: "match.feedback.recorded",
  messageReceived: "message.received",
  stakeStatusChanged: "stake.status.changed",
  agentConciergeSuggested: "agent.concierge.suggested",
  agentConciergeFeedback: "agent.concierge.feedback",
  agentSentinelFaceCheckStarted: "agent.sentinel.facecheck.started",
  agentSentinelFaceCheckApproved: "agent.sentinel.facecheck.approved",
  agentSentinelFaceCheckRejected: "agent.sentinel.facecheck.rejected",
  agentSentinelRiskAllow: "agent.sentinel.risk.allow",
  agentSentinelRiskChallenge: "agent.sentinel.risk.challenge",
  agentSentinelRiskBlock: "agent.sentinel.risk.block",
  memberMessagingInterstitialShown: "member.messaging.interstitial.shown",
  memberMessagingInterstitialBypassed: "member.messaging.interstitial.bypassed",
} as const;

export type DomainEventType = (typeof DOMAIN_EVENT_TYPES)[keyof typeof DOMAIN_EVENT_TYPES];

type DbClient = PrismaClient | Prisma.TransactionClient;

type DomainEventInput = {
  type: DomainEventType;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
};

const MAX_PAYLOAD_BYTES = 4096;

function safeJsonPayload(payload: Record<string, unknown>): {
  payload: Prisma.JsonObject;
  truncated: boolean;
  sizeBytes: number;
} {
  const json = JSON.stringify(payload ?? {});
  const sizeBytes = Buffer.byteLength(json, "utf8");
  if (sizeBytes <= MAX_PAYLOAD_BYTES) {
    return { payload: payload as Prisma.JsonObject, truncated: false, sizeBytes };
  }

  return {
    payload: {
      truncated: true,
      sizeBytes,
      keys: Object.keys(payload ?? {}).slice(0, 12),
    } as Prisma.JsonObject,
    truncated: true,
    sizeBytes,
  };
}

export async function recordDomainEvent(db: DbClient, input: DomainEventInput): Promise<void> {
  const { payload, truncated, sizeBytes } = safeJsonPayload(input.payload);

  await db.domainEvent.create({
    data: {
      type: input.type,
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      payload,
    },
  });

  if (truncated) {
    console.warn(
      JSON.stringify({
        event: "domain_event.payload_truncated",
        type: input.type,
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        sizeBytes,
        maxBytes: MAX_PAYLOAD_BYTES,
      }),
    );
  }
}

export async function enqueueDomainEvent(input: DomainEventInput & { db?: DbClient }): Promise<void> {
  const db = input.db ?? prisma;
  await recordDomainEvent(db, input);
}

export async function emitUserVerificationUpdated(
  db: DbClient,
  payload: {
    userId: string;
    phoneVerified?: boolean;
    selfieStatus?: string | null;
    previous?: {
      phoneVerified?: boolean;
      selfieStatus?: string | null;
    };
    source: "phone_check" | "selfie_admin" | "selfie_auto" | "facecheck";
  },
): Promise<void> {
  await recordDomainEvent(db, {
    type: DOMAIN_EVENT_TYPES.userVerificationUpdated,
    aggregateType: "user",
    aggregateId: payload.userId,
    payload,
  });
}

export async function emitMatchCreated(
  db: DbClient,
  payload: { matchId: string; userIds: string[]; status: string },
): Promise<void> {
  await recordDomainEvent(db, {
    type: DOMAIN_EVENT_TYPES.matchCreated,
    aggregateType: "match",
    aggregateId: payload.matchId,
    payload,
  });
}

export async function emitMatchChatOpened(
  db: DbClient,
  payload: { matchId: string; userIds: string[]; openedAt: string },
): Promise<void> {
  await recordDomainEvent(db, {
    type: DOMAIN_EVENT_TYPES.matchChatOpened,
    aggregateType: "match",
    aggregateId: payload.matchId,
    payload,
  });
}

export async function emitMatchFeedbackRecorded(
  db: DbClient,
  payload: { matchId: string; userId: string; action: string },
): Promise<void> {
  await recordDomainEvent(db, {
    type: DOMAIN_EVENT_TYPES.matchFeedbackRecorded,
    aggregateType: "match_feedback",
    aggregateId: payload.matchId,
    payload,
  });
}

export async function emitMessageReceived(
  db: DbClient,
  payload: {
    messageId: string;
    matchId: string;
    senderId: string;
    createdAt: string;
  },
): Promise<void> {
  await recordDomainEvent(db, {
    type: DOMAIN_EVENT_TYPES.messageReceived,
    aggregateType: "message",
    aggregateId: payload.messageId,
    payload,
  });
}

export async function emitStakeStatusChanged(
  db: DbClient,
  payload: {
    stakeId: string;
    matchId: string;
    status: string;
    previousStatus?: string;
  },
): Promise<void> {
  await recordDomainEvent(db, {
    type: DOMAIN_EVENT_TYPES.stakeStatusChanged,
    aggregateType: "date_stake",
    aggregateId: payload.stakeId,
    payload,
  });
}
