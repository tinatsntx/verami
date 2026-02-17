import crypto from "node:crypto";
import { CallSignalType, CallStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { featureFlags } from "../featureFlags/sdk";
import { env } from "../config/env";
import { callStartCounter, callDurationHistogram, callDropCounter, turnUsageCounter } from "../analytics/metrics";
import { publishEvent } from "../events/eventBus";
import { recordCallMetric } from "../analytics/dashboards";
import { experimentSDK } from "../experiments/sdk";

type Role = "initiator" | "receiver";

export type CreateCallResult = {
  callId: string;
  peerUserId: string;
  signalingToken: string;
  signalingUrl: string;
  iceServers: IceServer[];
  expiresAt: string;
  experimentVariant: string;
};

export type IceServer = {
  urls: string | string[];
  username?: string;
  credential?: string;
};

const TURN_TTL = env.TURN_CREDENTIAL_TTL;
type CallServicePrismaClient = Pick<typeof prisma, "match" | "callSession" | "callSignal" | "callFeedback" | "$transaction">;

const defaultPrismaClient: CallServicePrismaClient = prisma;
let prismaClient: CallServicePrismaClient = defaultPrismaClient;

function resolveCallStatus(statusKey: string, fallback: string): CallStatus {
  const value = (CallStatus as unknown as Record<string, string | undefined>)[statusKey];
  return (value ?? fallback) as CallStatus;
}

const CALL_STATUS = {
  pending: resolveCallStatus("pending", "pending"),
  ringing: resolveCallStatus("ringing", "ringing"),
  active: resolveCallStatus("active", "active"),
  completed: resolveCallStatus("completed", "completed"),
  cancelled: resolveCallStatus("cancelled", "cancelled"),
  failed: resolveCallStatus("failed", "failed")
} as const;

const TERMINAL_STATUSES: CallStatus[] = [CALL_STATUS.completed, CALL_STATUS.cancelled, CALL_STATUS.failed];

export function __setCallServicePrismaClientForTests(client?: CallServicePrismaClient): void {
  prismaClient = client ?? defaultPrismaClient;
}

function ensureFlagEnabled(enabled: boolean) {
  if (!enabled) {
    throw new Error("WebRTC calls feature disabled");
  }
}

function generateTurnCredentials(userId: string): { username: string; password: string; expiresAt: Date } {
  const expires = Math.floor(Date.now() / 1000) + TURN_TTL;
  const username = `${expires}:${userId}`;
  const password = crypto
    .createHmac("sha1", env.TURN_STATIC_SECRET)
    .update(username)
    .digest("base64");
  return { username, password, expiresAt: new Date(expires * 1000) };
}

function buildIceServers(username: string, password: string): IceServer[] {
  const servers: IceServer[] = [];
  if (env.STUN_URIS.length) {
    servers.push({ urls: env.STUN_URIS });
  }
  if (env.TURN_URIS.length) {
    servers.push({
      urls: env.TURN_URIS,
      username,
      credential: password
    });
  }
  return servers;
}

function signRtcToken(callId: string, userId: string, role: Role, ttlSeconds = TURN_TTL): string {
  const payload = {
    callId,
    userId,
    role,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds
  };
  const payloadBuffer = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto
    .createHmac("sha256", env.RTC_SIGNALING_SECRET)
    .update(payloadBuffer)
    .digest("base64url");
  return `${payloadBuffer}.${signature}`;
}

async function assertMatchParticipant(matchId: string, userId: string) {
  const match = await prismaClient.match.findUnique({
    where: { id: matchId },
    select: {
      id: true,
      userAId: true,
      userBId: true,
      status: true
    }
  });
  if (!match) {
    throw new Error("Match not found");
  }
  if (match.userAId !== userId && match.userBId !== userId) {
    throw new Error("Forbidden");
  }
  return match;
}

function resolvePeer(match: { userAId: string; userBId: string }, userId: string) {
  return match.userAId === userId ? match.userBId : match.userAId;
}

export async function createCallSession(args: {
  userId: string;
  matchId: string;
}): Promise<CreateCallResult> {
  ensureFlagEnabled(await featureFlags.isEnabled("webrtc_calls_v1"));
  const match = await assertMatchParticipant(args.matchId, args.userId);
  const peerId = resolvePeer(match, args.userId);

  const existing = await prismaClient.callSession.findFirst({
    where: {
      matchId: args.matchId,
      status: { in: [CALL_STATUS.pending, CALL_STATUS.ringing, CALL_STATUS.active] }
    },
    select: { id: true }
  });
  if (existing) {
    throw new Error("Call already in progress");
  }

  const signalingKey = crypto.randomUUID();
  const turnCredentials = generateTurnCredentials(args.userId);

  const call = await prismaClient.callSession.create({
    data: {
      matchId: args.matchId,
      initiatorId: args.userId,
      receiverId: peerId,
      status: CALL_STATUS.ringing,
      signalingKey,
      turnUsername: turnCredentials.username,
      turnPassword: turnCredentials.password,
      participants: {
        createMany: {
          data: [
            { userId: args.userId, role: "initiator", joinedAt: new Date() },
            { userId: peerId, role: "receiver" }
          ]
        }
      }
    }
  });

  callStartCounter.add(1, { role: "initiator" });
  publishEvent("call.started", { callId: call.id, matchId: args.matchId, initiatorId: args.userId });
  publishEvent("call_started", { callId: call.id, matchId: args.matchId, initiatorId: args.userId });
  recordCallMetric("started");

  const experimentVariant = await experimentSDK.assign(args.userId, "call_nudge");

  return {
    callId: call.id,
    peerUserId: peerId,
    signalingToken: signRtcToken(call.id, args.userId, "initiator"),
    signalingUrl: env.RTC_SIGNALING_URL,
    iceServers: buildIceServers(call.turnUsername, call.turnPassword),
    expiresAt: turnCredentials.expiresAt.toISOString(),
    experimentVariant
  };
}

export async function issueCallToken(
  callId: string,
  userId: string
): Promise<{ token: string; iceServers: IceServer[]; signalingUrl: string }> {
  ensureFlagEnabled(await featureFlags.isEnabled("webrtc_calls_v1"));
  const call = await prismaClient.callSession.findUnique({
    where: { id: callId },
    select: {
      id: true,
      initiatorId: true,
      receiverId: true,
      turnUsername: true,
      turnPassword: true,
      status: true
    }
  });
  if (!call) {
    throw new Error("Call not found");
  }
  if (
    call.status === CALL_STATUS.failed ||
    call.status === CALL_STATUS.completed ||
    call.status === CALL_STATUS.cancelled
  ) {
    throw new Error("Call no longer active");
  }
  let role: Role;
  if (call.initiatorId === userId) {
    role = "initiator";
  } else if (call.receiverId === userId) {
    role = "receiver";
  } else {
    throw new Error("Forbidden");
  }
  if (role === "receiver" && call.status === CALL_STATUS.ringing) {
    callStartCounter.add(1, { role: "receiver" });
  }

  return {
    token: signRtcToken(callId, userId, role),
    iceServers: buildIceServers(call.turnUsername, call.turnPassword),
    signalingUrl: env.RTC_SIGNALING_URL
  };
}

export async function recordSignal(args: {
  callId: string;
  senderId: string;
  type: CallSignalType;
  payload: unknown;
}): Promise<void> {
  ensureFlagEnabled(await featureFlags.isEnabled("webrtc_calls_v1"));
  const call = await prismaClient.callSession.findUnique({
    where: { id: args.callId },
    select: {
      id: true,
      status: true
    }
  });
  if (!call) throw new Error("Call not found");
  if (TERMINAL_STATUSES.includes(call.status)) {
    throw new Error("Call is already closed");
  }

  await prismaClient.$transaction(async (tx) => {
    await tx.callSignal.create({
      data: {
        callId: args.callId,
        senderId: args.senderId,
        type: args.type,
        payload: args.payload as Prisma.InputJsonValue
      }
    });

    if (args.type === CallSignalType.answer) {
      await tx.callSession.update({
        where: { id: args.callId },
        data: { status: CALL_STATUS.active, startedAt: new Date() }
      });
    }

    if (args.type === CallSignalType.candidate) {
      const candidateType = typeof args.payload === "object" && args.payload && "candidateType" in (args.payload as any)
        ? (args.payload as any).candidateType
        : undefined;
      if (candidateType === "relay") {
        turnUsageCounter.add(1);
      }
    }
  });
}

export async function endCallSession(args: {
  callId: string;
  userId: string;
  reason?: string;
}): Promise<{ status: CallStatus; durationSeconds?: number }> {
  ensureFlagEnabled(await featureFlags.isEnabled("webrtc_calls_v1"));
  const call = await prismaClient.callSession.findUnique({
    where: { id: args.callId },
    select: {
      id: true,
      initiatorId: true,
      receiverId: true,
      status: true,
      startedAt: true,
      createdAt: true
    }
  });
  if (!call) throw new Error("Call not found");
  if (call.initiatorId !== args.userId && call.receiverId !== args.userId) {
    throw new Error("Forbidden");
  }
  if (TERMINAL_STATUSES.includes(call.status)) {
    return { status: call.status, durationSeconds: undefined };
  }

  const endedAt = new Date();
  const startedAt = call.startedAt ?? call.createdAt;
  let durationSeconds = Math.max(0, Math.floor((endedAt.getTime() - startedAt.getTime()) / 1000));
  if (durationSeconds > env.MAX_CALL_DURATION_SECONDS) {
    durationSeconds = env.MAX_CALL_DURATION_SECONDS;
  }
  const finalStatus =
    args.reason && args.reason.toLowerCase() === "completed" ? CALL_STATUS.completed : CALL_STATUS.cancelled;

  await prismaClient.callSession.update({
    where: { id: args.callId },
    data: {
      status: finalStatus,
      endedAt,
      endReason: args.reason,
      durationSeconds
    }
  });

  if (finalStatus === CallStatus.completed) {
    callDurationHistogram.record(durationSeconds);
  } else {
    callDropCounter.add(1);
  }

  publishEvent("call.ended", { callId: args.callId, durationSeconds, reason: args.reason ?? "cancelled" });
  publishEvent("call_ended", { callId: args.callId, durationSeconds, reason: args.reason ?? "cancelled" });
  recordCallMetric("ended");

  return { status: finalStatus, durationSeconds };
}

export async function recordFeedback(args: {
  callId: string;
  userId: string;
  rating: number;
  notes?: string;
}): Promise<void> {
  ensureFlagEnabled(await featureFlags.isEnabled("webrtc_calls_v1"));
  if (args.rating < 1 || args.rating > 5) {
    throw new Error("Rating must be between 1 and 5");
  }
  const call = await prismaClient.callSession.findUnique({
    where: { id: args.callId },
    select: {
      id: true,
      initiatorId: true,
      receiverId: true
    }
  });
  if (!call) throw new Error("Call not found");
  if (call.initiatorId !== args.userId && call.receiverId !== args.userId) {
    throw new Error("Forbidden");
  }
  await prismaClient.callFeedback.upsert({
    where: {
      callId_userId: {
        callId: args.callId,
        userId: args.userId
      }
    },
    update: {
      rating: args.rating,
      notes: args.notes
    },
    create: {
      callId: args.callId,
      userId: args.userId,
      rating: args.rating,
      notes: args.notes
    }
  });
  publishEvent("call.feedback", { callId: args.callId, userId: args.userId, rating: args.rating });
  publishEvent("call_feedback_submitted", { callId: args.callId, userId: args.userId, rating: args.rating });
  recordCallMetric("feedback");
}

export function getCallIceServers(call: { turnUsername: string; turnPassword: string }): IceServer[] {
  return buildIceServers(call.turnUsername, call.turnPassword);
}
