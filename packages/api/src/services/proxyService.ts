import { Prisma, ProxyStatus } from "@prisma/client";
import { featureFlags } from "../featureFlags/sdk";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { getTwilioClient } from "../lib/twilio";
import { proxySessionCounter, proxySessionDuration } from "../analytics/metrics";
import { publishEvent } from "../events/eventBus";

const TWILIO_RESOURCE_ERROR = "Twilio Proxy unavailable";
const PROXY_TTL_MS = env.PROXY_SESSION_TTL_MINUTES * 60 * 1000;

type ProxyResponse = {
  id: string;
  matchId: string;
  proxyNumber: string;
  smsRelay: boolean;
  voiceRelay: boolean;
  expiresAt: string;
};

type ServiceDeps = {
  twilioClient?: ReturnType<typeof getTwilioClient>;
};

function ensureTwilioConfig() {
  if (!env.TWILIO_PROXY_SERVICE_SID || !env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN) {
    throw new Error("Twilio proxy not configured");
  }
}

function resolveTwilio(deps?: ServiceDeps) {
  if (deps?.twilioClient) {
    return deps.twilioClient;
  }
  ensureTwilioConfig();
  return getTwilioClient();
}

async function findMatchWithPhones(matchId: string) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      userA: true,
      userB: true
    }
  });
  if (!match) throw new Error("Match not found");
  if (!match.userA.phoneNumber || !match.userB.phoneNumber) {
    throw new Error("Both participants must have verified phone numbers");
  }
  return match;
}

function sanitizeProxy(session: Prisma.ProxySessionGetPayload<Record<string, never>>): ProxyResponse {
  return {
    id: session.id,
    matchId: session.matchId,
    proxyNumber: session.proxyNumber,
    smsRelay: session.smsRelay,
    voiceRelay: session.voiceRelay,
    expiresAt: session.expiresAt.toISOString()
  };
}

export async function createProxySession(matchId: string, userId: string, deps?: ServiceDeps): Promise<ProxyResponse> {
  if (!(await featureFlags.isEnabled("masked_pstn_v1"))) {
    throw new Error("Masked PSTN feature disabled");
  }

  const match = await findMatchWithPhones(matchId);
  if (match.userAId !== userId && match.userBId !== userId) {
    throw new Error("Forbidden");
  }

  const existing = await prisma.proxySession.findFirst({
    where: {
      matchId,
      status: ProxyStatus.active,
      expiresAt: { gt: new Date() }
    }
  });
  if (existing) {
    return sanitizeProxy(existing);
  }

  const ttl = Math.min(PROXY_TTL_MS, Math.max(0, match.expiresAt.getTime() - Date.now()));
  const expiresAt = new Date(Date.now() + ttl);

  const twilio = resolveTwilio(deps);
  try {
    const session = await twilio.proxy
      .services(env.TWILIO_PROXY_SERVICE_SID!)
      .sessions.create({
        uniqueName: `match_${matchId}_${Date.now()}`,
        ttl: Math.floor(ttl / 1000)
      });

    const participantA = await twilio.proxy
      .services(env.TWILIO_PROXY_SERVICE_SID!)
      .sessions(session.sid)
      .participants.create({
        identifier: match.userA.phoneNumber!
      });

    const participantB = await twilio.proxy
      .services(env.TWILIO_PROXY_SERVICE_SID!)
      .sessions(session.sid)
      .participants.create({
        identifier: match.userB.phoneNumber!
      });

    const inboundNumber = (session as { inboundNumber?: string }).inboundNumber ?? "masked";

    const record = await prisma.proxySession.create({
      data: {
        matchId,
        initiatorId: userId,
        sessionSid: session.sid,
        participantAId: participantA.sid,
        participantBId: participantB.sid,
        proxyNumber: inboundNumber,
        smsRelay: true,
        voiceRelay: true,
        expiresAt
      }
    });

    proxySessionCounter.add(1);
    publishEvent("proxy.session.created", { matchId, sessionSid: session.sid });

    await prisma.auditLog.create({
      data: {
        userId,
        action: "proxy.session.created",
        metadata: { matchId, proxyId: record.id }
      }
    });

    return sanitizeProxy(record);
  } catch (error) {
    throw new Error(`${TWILIO_RESOURCE_ERROR}: ${(error as Error).message}`);
  }
}

export async function closeProxySession(id: string, userId: string, deps?: ServiceDeps) {
  const proxy = await prisma.proxySession.findUnique({
    where: { id }
  });
  if (!proxy) {
    throw new Error("Proxy session not found");
  }
  const match = await prisma.match.findUnique({ where: { id: proxy.matchId } });
  if (!match || (match.userAId !== userId && match.userBId !== userId)) {
    throw new Error("Forbidden");
  }
  if (proxy.status === ProxyStatus.closed) {
    return;
  }
  const twilio = resolveTwilio(deps);
  await twilio.proxy.services(env.TWILIO_PROXY_SERVICE_SID!).sessions(proxy.sessionSid).update({ status: "closed" });
  await prisma.proxySession.update({
    where: { id },
    data: {
      status: ProxyStatus.closed,
      closedAt: new Date()
    }
  });
  if (proxy.createdAt) {
    proxySessionDuration.record(Math.max(0, Date.now() - proxy.createdAt.getTime()) / 1000);
  }
  publishEvent("proxy.session.closed", { matchId: proxy.matchId, sessionSid: proxy.sessionSid });
}

export async function expireProxySessions(deps?: ServiceDeps) {
  const now = new Date();
  const expiring = await prisma.proxySession.findMany({
    where: {
      status: ProxyStatus.active,
      expiresAt: { lte: now }
    }
  });
  if (!expiring.length) return 0;
  const twilio = resolveTwilio(deps);
  for (const session of expiring) {
    await twilio.proxy.services(env.TWILIO_PROXY_SERVICE_SID!).sessions(session.sessionSid).update({ status: "closed" });
  }
  await prisma.proxySession.updateMany({
    where: { id: { in: expiring.map((s) => s.id) } },
    data: {
      status: ProxyStatus.closed,
      closedAt: now
    }
  });
  return expiring.length;
}

export async function closeProxySessionsForMatch(matchId: string, deps?: ServiceDeps) {
  const active = await prisma.proxySession.findMany({
    where: { matchId, status: ProxyStatus.active }
  });
  if (!active.length) return;
  const twilio = resolveTwilio(deps);
  for (const proxy of active) {
    await twilio.proxy.services(env.TWILIO_PROXY_SERVICE_SID!).sessions(proxy.sessionSid).update({ status: "closed" });
  }
  await prisma.proxySession.updateMany({
    where: { matchId, status: ProxyStatus.active },
    data: {
      status: ProxyStatus.closed,
      closedAt: new Date()
    }
  });
}
