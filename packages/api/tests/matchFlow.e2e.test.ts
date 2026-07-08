import { beforeEach, describe, expect, test, vi } from "vitest";

type MatchStatus = "pending" | "active" | "expired" | "unmatched";
type MatchPolicy = "women_first" | "either_first" | "prompt_only";
type ConversationState = "awaiting_first_message" | "active" | "expired";
type Gender = "woman" | "man" | "nonbinary" | "unspecified";

type Conversation = {
  id: string;
  matchId: string;
  createdAt: Date;
  firstMessageAt: Date | null;
  state: ConversationState;
};

type MatchRecord = {
  id: string;
  userAId: string;
  userBId: string;
  policy: MatchPolicy;
  status: MatchStatus;
  createdAt: Date;
  expiresAt: Date;
  extendedById: string | null;
  startedViaPromptId: string | null;
};

type StoredMatch = MatchRecord & {
  conversationId: string;
};

const users = new Map<
  string,
  {
    id: string;
    displayName?: string | null;
    gender: Gender;
  }
>();

const matches = new Map<string, StoredMatch>();
const conversations = new Map<string, Conversation>();
const openingMoves = new Map<string, { id: string; userId: string; promptText: string; idx: number }>();
const auditLog: { action: string; metadata: any }[] = [];

function hydrateMatch(match: StoredMatch) {
  return {
    ...sanitizeMatch(match),
    conversation: conversations.get(match.conversationId)!,
    startedViaPrompt: match.startedViaPromptId ? openingMoves.get(match.startedViaPromptId) ?? null : null,
    userA: users.get(match.userAId)!,
    userB: users.get(match.userBId)!
  };
}

function sanitizeMatch(match: StoredMatch) {
  const { conversationId, ...rest } = match;
  return rest;
}

import { createMatch, extendMatch, startConversationViaPrompt } from "../src/services/matchService";
import { expireDueMatches } from "../src/services/matchService";
import * as proxyService from "../src/services/proxyService";
import { prisma } from "../src/lib/prisma";

describe("match flow e2e", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(proxyService, "closeProxySessionsForMatch").mockResolvedValue();
    vi.spyOn(prisma.match, "create").mockImplementation(async ({ data }: any) => {
      const id = `match_${matches.size + 1}`;
      const conversationId = `convo_${conversations.size + 1}`;
      const record: StoredMatch = {
        id,
        userAId: data.userAId,
        userBId: data.userBId,
        policy: data.policy as MatchPolicy,
        status: (data.status ?? "pending") as MatchStatus,
        createdAt: data.createdAt ?? new Date(),
        expiresAt: data.expiresAt ?? new Date(Date.now() + 24 * 60 * 60 * 1000),
        extendedById: null,
        startedViaPromptId: null,
        conversationId
      };
      matches.set(id, record);
      const conversation: Conversation = {
        id: conversationId,
        matchId: id,
        createdAt: new Date(),
        firstMessageAt: null,
        state: "awaiting_first_message" as ConversationState
      };
      conversations.set(conversationId, conversation);
      return {
        ...sanitizeMatch(record),
        conversation,
        startedViaPrompt: null
      } as any;
    });
    vi.spyOn(prisma.match, "findUnique").mockImplementation(async ({ where }: any) => {
      const found = matches.get(where.id);
      if (!found) return null;
      return hydrateMatch(found) as any;
    });
    vi.spyOn(prisma.match, "update").mockImplementation(async ({ where, data, include }: any) => {
      const found = matches.get(where.id);
      if (!found) throw new Error("match not found");
      const updated: StoredMatch = {
        ...found,
        ...("expiresAt" in data ? { expiresAt: data.expiresAt } : {}),
        ...("extendedById" in data ? { extendedById: data.extendedById ?? null } : {}),
        ...("status" in data ? { status: data.status } : {}),
        ...("startedViaPromptId" in data ? { startedViaPromptId: data.startedViaPromptId ?? null } : {})
      };
      matches.set(where.id, updated);
      if (data.conversation?.update) {
        const convo = conversations.get(found.conversationId)!;
        conversations.set(found.conversationId, {
          ...convo,
          ...data.conversation.update
        });
      }
      const result = hydrateMatch(updated);
      if (include?.conversation) {
        (result as any).conversation = conversations.get(updated.conversationId)!;
      }
      if (include?.startedViaPrompt) {
        (result as any).startedViaPrompt = updated.startedViaPromptId
          ? openingMoves.get(updated.startedViaPromptId) ?? null
          : null;
      }
      return result as any;
    });
    vi.spyOn(prisma.match, "findMany").mockImplementation(async ({ where }: any) => {
      const arr = Array.from(matches.values()).filter((match) => {
        const statusOk = !where.status || (Array.isArray(where.status.in) ? where.status.in.includes(match.status) : true);
        const expiresOk = !where.expiresAt || (where.expiresAt?.lte ? match.expiresAt <= where.expiresAt.lte : true);
        return statusOk && expiresOk;
      });
      return arr.map((match) => ({
        ...hydrateMatch(match),
        conversation: conversations.get(match.conversationId)!
      })) as any;
    });

    vi.spyOn(prisma.match, "updateMany").mockImplementation(async ({ where, data }: any) => {
      let count = 0;
      const ids = where.id?.in || [];
      for (const id of ids) {
        const found = matches.get(id);
        if (found) {
          matches.set(id, {
            ...found,
            ...data
          });
          count++;
        }
      }
      return { count } as any;
    });

    vi.spyOn(prisma.conversation, "updateMany").mockImplementation(async ({ where, data }: any) => {
      let count = 0;
      const ids = where.id?.in || [];
      for (const id of ids) {
        const convo = conversations.get(id);
        if (convo) {
          conversations.set(id, {
            ...convo,
            ...data
          });
          count++;
        }
      }
      return { count } as any;
    });
    vi.spyOn(prisma.conversation, "findUnique").mockImplementation(async ({ where }: any) => {
      const convo = conversations.get(where.id);
      if (!convo) return null;
      return {
        ...convo,
        match: hydrateMatch(matches.get(convo.matchId)!)
      } as any;
    });
    vi.spyOn(prisma.openingMove, "findUnique").mockImplementation(async ({ where }: any) => {
      return (openingMoves.get(where.id) ?? null) as any;
    });
    vi.spyOn(prisma.auditLog, "findFirst").mockImplementation(async ({ where }: any) => {
      return (
        auditLog.find((entry) => entry.action === where.action && entry.metadata?.matchId === where.metadata.equals) ??
        null
      ) as any;
    });
    vi.spyOn(prisma.auditLog, "create").mockImplementation(async ({ data }: any) => {
      auditLog.push({ action: data.action, metadata: data.metadata });
      return data as any;
    });
    vi.spyOn(prisma.riskScore, "findUnique").mockResolvedValue({ score: 0 } as any);

    matches.clear();
    conversations.clear();
    openingMoves.clear();
    auditLog.length = 0;
    users.clear();
    users.set("user_a", { id: "user_a", displayName: "A", gender: "woman" });
    users.set("user_b", { id: "user_b", displayName: "B", gender: "man" });
    openingMoves.set("prompt_1", { id: "prompt_1", userId: "user_a", promptText: "What made you smile today?", idx: 0 });
  });

  test("create -> extend -> prompt start -> expire", async () => {
    const match = await createMatch({
      userAId: "user_a",
      userBId: "user_b",
      policy: "women_first"
    });
    expect(match.status).toBe("pending");

    const extended = await extendMatch(match.id, "user_a");
    expect(extended.extendedById).toBe("user_a");

    const convoUpdate = await startConversationViaPrompt({
      conversationId: match.conversation!.id,
      userId: "user_a",
      promptId: "prompt_1"
    });
    expect(convoUpdate.status).toBe("active");
    expect(convoUpdate.startedViaPromptId).toBe("prompt_1");
    expect(convoUpdate.conversation?.state).toBe("active");
    expect(convoUpdate.conversation?.firstMessageAt).toBeInstanceOf(Date);

    await expireDueMatches(new Date(Date.now() + 2 * 24 * 60 * 60 * 1000));
    const final = matches.get(match.id)!;
    expect(final.status).toBe("expired");
  });
});
