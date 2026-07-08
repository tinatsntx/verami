import type { Queue } from "bullmq";
import { ConversationState, Gender, MatchPolicy, MatchStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { canStartWithPrompt } from "./matchPolicy";
import {
  matchCreatedCounter,
  matchExpiredCounter,
  matchExtensionCounter,
  openingMoveStartCounter,
  firstMessageWithin24hCounter
} from "../analytics/metrics";
import { publishEvent } from "../events/eventBus";
import { sendMatchNudge } from "./notificationService";
import { closeProxySessionsForMatch } from "./proxyService";
import { ensureUserAllowed } from "./riskService";
import { recordMatchActivation } from "../analytics/dashboards";

export const MATCH_TTL_MINUTES = 1440; // 24 hours
const EXTENSION_MINUTES = 720; // 12 hours

const MATCH_INCLUDE = {
  conversation: true,
  startedViaPrompt: true,
  userA: true,
  userB: true
} satisfies Prisma.MatchInclude;

type MatchWithRelations = Prisma.MatchGetPayload<{ include: typeof MATCH_INCLUDE }>;

const CONVERSATION_WITH_MATCH_INCLUDE = {
  match: {
    include: MATCH_INCLUDE
  }
} satisfies Prisma.ConversationInclude;

type ConversationWithMatch = Prisma.ConversationGetPayload<{ include: typeof CONVERSATION_WITH_MATCH_INCLUDE }>;

function minuteDiff(date: Date, compare: Date) {
  return Math.floor((date.getTime() - compare.getTime()) / 60000);
}

export async function createMatch(payload: {
  userAId: string;
  userBId: string;
  policy: MatchPolicy;
  expiresAt?: Date;
}): Promise<MatchWithRelations> {
  await ensureUserAllowed(payload.userAId);
  await ensureUserAllowed(payload.userBId);
  const expiresAt = payload.expiresAt ?? new Date(Date.now() + MATCH_TTL_MINUTES * 60 * 1000);

  const match = await prisma.match.create({
    data: {
      userAId: payload.userAId,
      userBId: payload.userBId,
      policy: payload.policy,
      status: MatchStatus.pending,
      expiresAt,
      conversation: {
        create: {}
      }
    },
    include: MATCH_INCLUDE
  });

  matchCreatedCounter.add(1);
  publishEvent("match.created", { matchId: match.id, policy: match.policy });
  publishEvent("match_created", { matchId: match.id, policy: match.policy });
  recordMatchActivation("created");
  return match;
}

export async function getMatch(matchId: string, viewerId: string): Promise<MatchWithRelations> {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: MATCH_INCLUDE
  });

  if (!match) {
    throw new Error("Match not found");
  }
  if (match.userAId !== viewerId && match.userBId !== viewerId) {
    throw new Error("Forbidden");
  }

  return match;
}

export async function extendMatch(matchId: string, userId: string): Promise<MatchWithRelations> {
  await ensureUserAllowed(userId);
  const match = await prisma.match.findUnique({
    where: { id: matchId }
  });

  if (!match) {
    throw new Error("Match not found");
  }
  if (match.userAId !== userId && match.userBId !== userId) {
    throw new Error("Forbidden");
  }
  if (match.extendedById) {
    throw new Error("Extension already used");
  }
  if (match.status === MatchStatus.expired) {
    throw new Error("Match already expired");
  }

  const newExpiry = new Date(match.expiresAt.getTime() + EXTENSION_MINUTES * 60 * 1000);

  const updated = await prisma.match.update({
    where: { id: matchId },
    data: {
      expiresAt: newExpiry,
      extendedById: userId
    },
    include: MATCH_INCLUDE
  });

  matchExtensionCounter.add(1);
  publishEvent("match.extended", { matchId, userId, expiresAt: newExpiry.toISOString() });
  publishEvent("match_extended", { matchId, userId, expiresAt: newExpiry.toISOString() });
  recordMatchActivation("extended");
  return updated;
}

export async function startConversationViaPrompt(args: {
  conversationId: string;
  userId: string;
  promptId?: string;
}): Promise<MatchWithRelations> {
  await ensureUserAllowed(args.userId);
  const conversation = await prisma.conversation.findUnique({
    where: { id: args.conversationId },
    include: CONVERSATION_WITH_MATCH_INCLUDE
  });

  if (!conversation) {
    throw new Error("Conversation not found");
  }

  const { match } = conversation as ConversationWithMatch;

  if (!match) {
    throw new Error("Match not found");
  }
  if (match.status === MatchStatus.expired) {
    throw new Error("Match expired");
  }
  if (match.userAId !== args.userId && match.userBId !== args.userId) {
    throw new Error("Forbidden");
  }

  const prompt = args.promptId
    ? await prisma.openingMove.findUnique({ where: { id: args.promptId } })
    : null;

  if (args.promptId && !prompt) {
    throw new Error("Prompt not found");
  }
  if (prompt && prompt.userId !== args.userId) {
    throw new Error("Prompt does not belong to user");
  }

  const starter = match.userAId === args.userId ? match.userA : match.userB;
  const other = match.userAId === args.userId ? match.userB : match.userA;
  if (!starter || !other) {
    throw new Error("Match participant missing");
  }

  const allowed = canStartWithPrompt({
    policy: match.policy,
    starterGender: starter.gender as Gender,
    otherGender: other.gender as Gender,
    usingPrompt: Boolean(prompt)
  });

  if (!allowed) {
    throw new Error("Opening move not allowed by policy");
  }

  const updated = await prisma.match.update({
    where: { id: match.id },
    data: {
      status: MatchStatus.active,
      startedViaPromptId: prompt?.id ?? null,
      conversation: {
        update: {
          state: ConversationState.active,
          firstMessageAt: new Date()
        }
      }
    },
    include: MATCH_INCLUDE
  });

  openingMoveStartCounter.add(1);
  if (updated.conversation?.firstMessageAt) {
    const minutesBetween = minuteDiff(updated.conversation.firstMessageAt, updated.createdAt);
    if (minutesBetween <= MATCH_TTL_MINUTES) {
      firstMessageWithin24hCounter.add(1);
    }
  }

  publishEvent("convo.started", {
    matchId: match.id,
    conversationId: conversation.id,
    userId: args.userId
  });
  recordMatchActivation("started");

  return updated;
}

export async function expireDueMatches(reference = new Date()) {
  const matches = await prisma.match.findMany({
    where: {
      status: { in: [MatchStatus.pending, MatchStatus.active] },
      expiresAt: { lte: reference }
    },
    include: {
      conversation: true
    }
  });

  const matchIds = matches.map((m) => m.id);
  const conversationIds = matches
    .map((m) => m.conversation?.id)
    .filter((id): id is string => Boolean(id));

  if (matchIds.length > 0) {
    await prisma.match.updateMany({
      where: { id: { in: matchIds } },
      data: { status: MatchStatus.expired }
    });
  }

  if (conversationIds.length > 0) {
    await prisma.conversation.updateMany({
      where: { id: { in: conversationIds } },
      data: { state: ConversationState.expired }
    });
  }

  await Promise.all(
    matches.map(async (match) => {
      await closeProxySessionsForMatch(match.id);
      matchExpiredCounter.add(1);
      publishEvent("match.expired", { matchId: match.id });
      publishEvent("match_expired", { matchId: match.id });
      recordMatchActivation("expired");
    })
  );
}

export async function enqueueExpiryJob(queue: Queue) {
  await queue.add(
    "expireMatches",
    {},
    {
      jobId: "expireMatches",
      repeat: { every: 60_000 },
      removeOnComplete: 100,
      removeOnFail: 100
    }
  );
}

export async function processExpiryJob(name: string) {
  if (name !== "expireMatches") return;
  await expireDueMatches(new Date());
  await scheduleNudges();
}

async function scheduleNudges() {
  const now = new Date();
  const twelveHoursFromNow = new Date(now.getTime() + 12 * 60 * 60 * 1000);
  const twoHoursFromNow = new Date(now.getTime() + 2 * 60 * 60 * 1000);

  const matches = await prisma.match.findMany({
    where: {
      status: MatchStatus.pending,
      expiresAt: { gte: now }
    },
    select: {
      id: true,
      expiresAt: true
    }
  });

  for (const match of matches) {
    const expiryMs = match.expiresAt.getTime();
    if (Math.abs(expiryMs - twelveHoursFromNow.getTime()) < 60_000) {
      await sendMatchNudge(match.id, "12h");
    }
    if (Math.abs(expiryMs - twoHoursFromNow.getTime()) < 60_000) {
      await sendMatchNudge(match.id, "2h");
    }
  }
}
