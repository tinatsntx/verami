import jwt from "jsonwebtoken";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const app = createApp();

const USER_A_ID = "11111111-1111-4111-8111-111111111111";
const USER_B_ID = "22222222-2222-4222-8222-222222222222";
const MATCH_ID = "33333333-3333-4333-8333-333333333333";
const USER_A_EMAIL = "user-a@example.com";
const USER_B_EMAIL = "user-b@example.com";

type TestUser = {
  id: string;
  email: string;
  launchRiskFlags: unknown;
  phoneVerified: boolean;
  selfieStatus: string;
  solicitationStrikes: number;
  lastSolicitationAt: Date | null;
  profile: { bio: string | null };
};

type TestMatch = {
  id: string;
  a: string;
  b: string;
  status: string;
  aChatConfirmedAt: Date | null;
  bChatConfirmedAt: Date | null;
  chatOpenedAt: Date | null;
  closesAt: Date | null;
};

type TestMessage = {
  id: string;
  matchId: string;
  senderId: string;
  body: string;
  createdAt: Date;
};

const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
const matchFindFirstMock = vi.spyOn(prisma.match, "findFirst");
const matchFindUniqueMock = vi.spyOn(prisma.match, "findUnique");
const matchCreateMock = vi.spyOn(prisma.match, "create");
const matchUpdateMock = vi.spyOn(prisma.match, "update");
const matchSlateFindUniqueMock = vi.spyOn(prisma.matchSlate, "findUnique");
const messageCreateMock = vi.spyOn(prisma.matchMessage, "create");
const messageCountMock = vi.spyOn(prisma.matchMessage, "count");
const messageFindManyMock = vi.spyOn(prisma.matchMessage, "findMany");
const conciergeActionFindFirstMock = vi.spyOn(prisma.conciergeAction, "findFirst");
const adminAuditFindFirstMock = vi.spyOn(prisma.adminAudit, "findFirst");
const adminAuditCreateMock = vi.spyOn(prisma.adminAudit, "create");
const domainEventCreateMock = vi.spyOn(prisma.domainEvent, "create");
const transactionMock = vi.spyOn(prisma, "$transaction");
const queryRawMock = vi.spyOn(prisma, "$queryRaw");

const pickFields = (source: Record<string, unknown>, select: Record<string, unknown>) => {
  const result: Record<string, unknown> = {};
  Object.entries(select).forEach(([key, config]) => {
    if (!config) {
      return;
    }
    if (config === true) {
      result[key] = source[key];
      return;
    }
    if (typeof config === "object" && config && "select" in (config as Record<string, unknown>)) {
      const nestedSelect = (config as { select?: Record<string, unknown> }).select ?? {};
      const nestedSource = source[key] as Record<string, unknown> | null | undefined;
      if (!nestedSource || typeof nestedSource !== "object") {
        result[key] = null;
        return;
      }
      result[key] = pickFields(nestedSource, nestedSelect);
      return;
    }
    result[key] = source[key];
  });
  return result;
};

const projectUser = (user: TestUser, args: any) => {
  const full = {
    id: user.id,
    email: user.email,
    launchRiskFlags: user.launchRiskFlags,
    phoneVerified: user.phoneVerified,
    selfieStatus: user.selfieStatus,
    solicitationStrikes: user.solicitationStrikes,
    lastSolicitationAt: user.lastSolicitationAt,
    profile: user.profile,
  } as Record<string, unknown>;

  if (args?.select) {
    return pickFields(full, args.select as Record<string, unknown>);
  }
  if (args?.include) {
    return pickFields(full, args.include as Record<string, unknown>);
  }
  return full;
};

describe("matches + messaging flow", () => {
  const usersById = new Map<string, TestUser>();
  const usersByEmail = new Map<string, TestUser>();
  let matchState: TestMatch | null = null;
  let messages: TestMessage[] = [];

  beforeEach(() => {
    usersById.clear();
    usersByEmail.clear();
    messages = [];
    matchState = null;

    process.env.ABUSE_GUARDRAILS_ENABLED = "0";
    process.env.RISK_ENGINE_MODE = "off";

    const userA: TestUser = {
      id: USER_A_ID,
      email: USER_A_EMAIL,
      launchRiskFlags: null,
      phoneVerified: true,
      selfieStatus: "approved",
      solicitationStrikes: 0,
      lastSolicitationAt: null,
      profile: { bio: null },
    };

    const userB: TestUser = {
      id: USER_B_ID,
      email: USER_B_EMAIL,
      launchRiskFlags: null,
      phoneVerified: true,
      selfieStatus: "approved",
      solicitationStrikes: 0,
      lastSolicitationAt: null,
      profile: { bio: null },
    };

    usersById.set(userA.id, userA);
    usersById.set(userB.id, userB);
    usersByEmail.set(userA.email, userA);
    usersByEmail.set(userB.email, userB);

    userFindUniqueMock.mockReset();
    matchFindFirstMock.mockReset();
    matchFindUniqueMock.mockReset();
    matchCreateMock.mockReset();
    matchUpdateMock.mockReset();
    matchSlateFindUniqueMock.mockReset();
    messageCreateMock.mockReset();
    messageCountMock.mockReset();
    messageFindManyMock.mockReset();
    conciergeActionFindFirstMock.mockReset();
    adminAuditFindFirstMock.mockReset();
    adminAuditCreateMock.mockReset();
    domainEventCreateMock.mockReset();
    transactionMock.mockReset();
    queryRawMock.mockReset();

    userFindUniqueMock.mockImplementation(async (args: any) => {
      const where = args?.where ?? {};
      const byId = typeof where.id === "string" ? usersById.get(where.id) : null;
      if (byId) {
        return projectUser(byId, args);
      }
      const byEmail = typeof where.email === "string" ? usersByEmail.get(where.email.toLowerCase()) : null;
      if (byEmail) {
        return projectUser(byEmail, args);
      }
      return null;
    });

    matchFindFirstMock.mockImplementation(async (args: any) => {
      if (!matchState) {
        return null;
      }
      const conditions = (args?.where?.OR ?? []) as Array<{ a?: string; b?: string }>;
      const found = conditions.some(
        (entry) =>
          (entry.a === matchState?.a && entry.b === matchState?.b) ||
          (entry.a === matchState?.b && entry.b === matchState?.a),
      );
      return found ? { ...matchState } : null;
    });

    matchSlateFindUniqueMock.mockImplementation(async (args: any) => ({
      data: {
        ok: true,
        items: args?.where?.userId === USER_A_ID ? [{ id: USER_B_ID }] : [],
      },
    }) as any);

    matchCreateMock.mockImplementation(async (args: any) => {
      const now = new Date();
      matchState = {
        id: MATCH_ID,
        a: args.data.a,
        b: args.data.b,
        status: args.data.status ?? "chat_pending",
        aChatConfirmedAt: null,
        bChatConfirmedAt: null,
        chatOpenedAt: null,
        closesAt: args.data.closesAt ?? null,
      };
      return {
        ...matchState,
        createdAt: now,
        closesAt: null,
      };
    });

    matchUpdateMock.mockImplementation(async (args: any) => {
      if (!matchState || args?.where?.id !== matchState.id) {
        throw new Error("match_not_found");
      }
      matchState = {
        ...matchState,
        ...args.data,
      };
      return { ...matchState };
    });

    matchFindUniqueMock.mockImplementation(async (args: any) => {
      if (!matchState || args?.where?.id !== matchState.id) {
        return null;
      }
      if (args?.include?.messages) {
        // Honour the route's orderBy (createdAt, then id; asc or desc) like Prisma would.
        const orderBy = args.include.messages.orderBy;
        const entries = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : []) as Array<
          Record<string, "asc" | "desc">
        >;
        const ordered = [...messages].sort((left, right) => {
          for (const entry of entries) {
            for (const [field, direction] of Object.entries(entry)) {
              const l = field === "createdAt" ? left.createdAt.getTime() : (left as any)[field];
              const r = field === "createdAt" ? right.createdAt.getTime() : (right as any)[field];
              if (l !== r) return (l < r ? -1 : 1) * (direction === "desc" ? -1 : 1);
            }
          }
          return 0;
        });
        const take = args.include.messages.take as number | undefined;
        const selected = typeof take === "number" ? ordered.slice(0, take) : ordered;
        return {
          ...matchState,
          messages: selected,
        };
      }
      return { ...matchState };
    });

    messageCreateMock.mockImplementation(async (args: any) => {
      const created: TestMessage = {
        id: `msg-${messages.length + 1}`,
        matchId: args.data.matchId,
        senderId: args.data.senderId,
        body: args.data.body,
        createdAt: args.data.createdAt ?? new Date(),
      };
      messages.push(created);
      return created;
    });

    messageCountMock.mockImplementation(async (args: any) => {
      const matchId = args?.where?.matchId;
      return messages.filter((entry) => entry.matchId === matchId).length;
    });

    messageFindManyMock.mockImplementation(async (args: any) => {
      const matchId = args?.where?.matchId;
      return messages.filter((entry) => entry.matchId === matchId);
    });

    conciergeActionFindFirstMock.mockResolvedValue(null);
    adminAuditFindFirstMock.mockResolvedValue(null);
    adminAuditCreateMock.mockResolvedValue({ id: "audit-1" } as any);
    domainEventCreateMock.mockResolvedValue({ id: "event-1" } as any);
    transactionMock.mockImplementation(async (callback: any) => callback(prisma));
    queryRawMock.mockResolvedValue([{ id: MATCH_ID }] as never);
  });

  it("does not create a match for a target outside the caller's curated slate", async () => {
    matchSlateFindUniqueMock.mockResolvedValue({ data: { ok: true, items: [] } } as any);
    const tokenA = jwt.sign({ sub: USER_A_ID }, JWT_SECRET);

    const response = await request(app)
      .post("/v1/matches/chat/consent")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ email: USER_A_EMAIL, targetUserId: USER_B_ID, confirm: true })
      .expect(404);

    expect(response.body.error).toBe("match_not_found");
    expect(matchCreateMock).not.toHaveBeenCalled();
  });

  it("stores reciprocal pairs in one canonical order", async () => {
    matchSlateFindUniqueMock.mockResolvedValue({ data: { ok: true, items: [{ id: USER_A_ID }] } } as any);
    const tokenB = jwt.sign({ sub: USER_B_ID }, JWT_SECRET);

    await request(app)
      .post("/v1/matches/chat/consent")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ email: USER_B_EMAIL, targetUserId: USER_A_ID, confirm: true })
      .expect(200);

    expect(matchCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ a: USER_A_ID, b: USER_B_ID }),
      }),
    );
  });

  it("recovers the match created by a simultaneous reciprocal consent", async () => {
    matchSlateFindUniqueMock.mockResolvedValue({ data: { ok: true, items: [{ id: USER_A_ID }] } } as any);
    matchFindFirstMock
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockImplementationOnce(async () => {
        matchState = {
          id: MATCH_ID,
          a: USER_A_ID,
          b: USER_B_ID,
          status: "chat_pending",
          aChatConfirmedAt: null,
          bChatConfirmedAt: null,
          chatOpenedAt: null,
          closesAt: new Date(Date.now() + 60_000),
        };
        return { ...matchState } as any;
      });
    matchCreateMock.mockRejectedValueOnce({ code: "P2002" });
    const tokenB = jwt.sign({ sub: USER_B_ID }, JWT_SECRET);

    const response = await request(app)
      .post("/v1/matches/chat/consent")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({ email: USER_B_EMAIL, targetUserId: USER_A_ID, confirm: true })
      .expect(200);

    expect(response.body.ok).toBe(true);
    expect(matchCreateMock).toHaveBeenCalledOnce();
    expect(matchFindFirstMock).toHaveBeenCalledTimes(3);
  });

  it("requires mutual consent before messages, then allows two-way chat", async () => {
    const tokenA = jwt.sign({ sub: USER_A_ID }, JWT_SECRET);
    const tokenB = jwt.sign({ sub: USER_B_ID }, JWT_SECRET);

    const forgedConsent = await request(app)
      .post("/v1/matches/chat/consent")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        email: USER_B_EMAIL,
        targetUserId: USER_A_ID,
        confirm: true,
      })
      .expect(400);

    expect(forgedConsent.body.error).toBe("cannot_chat_with_self");

    const consentA = await request(app)
      .post("/v1/matches/chat/consent")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        email: USER_A_EMAIL,
        targetUserId: USER_B_ID,
        confirm: true,
      })
      .expect(200);

    expect(consentA.body.ok).toBe(true);
    expect(consentA.body.chat.canChat).toBe(false);
    expect(consentA.body.chat.youConfirmed).toBe(true);
    expect(consentA.body.chat.themConfirmed).toBe(false);

    const blockedMessage = await request(app)
      .post("/v1/matches/chat/messages")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        email: USER_B_EMAIL,
        matchId: MATCH_ID,
        body: "Hey there",
      })
      .expect(403);

    expect(blockedMessage.body.ok).toBe(false);
    expect(blockedMessage.body.error).toBe("chat_not_ready");

    const consentB = await request(app)
      .post("/v1/matches/chat/consent")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({
        email: USER_B_EMAIL,
        targetUserId: USER_A_ID,
        confirm: true,
      })
      .expect(200);

    expect(consentB.body.ok).toBe(true);
    expect(consentB.body.chat.canChat).toBe(true);
    expect(consentB.body.chat.chatOpenedAt).toBeTruthy();

    const firstMessage = await request(app)
      .post("/v1/matches/chat/messages")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({
        email: USER_A_EMAIL,
        matchId: MATCH_ID,
        body: "Great to connect.",
      })
      .expect(200);

    expect(firstMessage.body.ok).toBe(true);
    expect(firstMessage.body.message.senderId).toBe(USER_A_ID);
    expect(firstMessage.body.message.body).toBe("Great to connect.");

    await request(app)
      .post("/v1/matches/chat/messages")
      .set("Authorization", `Bearer ${tokenB}`)
      .send({
        email: USER_B_EMAIL,
        matchId: MATCH_ID,
        body: "Likewise!",
      })
      .expect(200);

    const threadForA = await request(app)
      .get("/v1/matches/chat/messages")
      .set("Authorization", `Bearer ${tokenA}`)
      .query({ email: USER_B_EMAIL, matchId: MATCH_ID, limit: 50 })
      .expect(200);

    expect(threadForA.body.ok).toBe(true);
    expect(threadForA.body.chat.canChat).toBe(true);
    expect(threadForA.body.messages).toHaveLength(2);
    expect(threadForA.body.messages[0].body).toBe("Great to connect.");
    expect(threadForA.body.messages[0].isYou).toBe(true);
    expect(threadForA.body.messages[1].body).toBe("Likewise!");
    expect(threadForA.body.messages[1].isYou).toBe(false);
  });

  it("rechecks mutual consent while holding the match row lock", async () => {
    const now = new Date();
    matchState = {
      id: MATCH_ID,
      a: USER_A_ID,
      b: USER_B_ID,
      status: "chat_open",
      aChatConfirmedAt: now,
      bChatConfirmedAt: now,
      chatOpenedAt: now,
      closesAt: new Date(now.getTime() + 60_000),
    };
    queryRawMock.mockImplementationOnce(async () => {
      matchState = { ...matchState!, bChatConfirmedAt: null, status: "chat_pending", chatOpenedAt: null };
      return [{ id: MATCH_ID }] as never;
    });
    const tokenA = jwt.sign({ sub: USER_A_ID }, JWT_SECRET);

    const response = await request(app)
      .post("/v1/matches/chat/messages")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ email: USER_A_EMAIL, matchId: MATCH_ID, body: "This must not be sent." })
      .expect(403);

    expect(response.body.error).toBe("chat_not_ready");
    expect(messageCreateMock).not.toHaveBeenCalled();
  });
});
