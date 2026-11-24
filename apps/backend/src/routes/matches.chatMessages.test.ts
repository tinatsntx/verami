import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// No database: prisma is replaced by an in-memory fake. Auth (JWT), the launch/step-up gates
// and requireFaceCheck("messaging") all run for real against that fake; Face Check is set to
// required_for_messaging and the fake reports the members as passed. The member-block guard
// also runs for real and the fake reports no blocks between the members.
vi.mock("../db/prisma", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    match: { findUnique: vi.fn() },
    faceCheckAttempt: { findFirst: vi.fn() },
    memberBlock: { findFirst: vi.fn() },
  },
}));

import { createApp } from "../app";
import { prisma } from "../db/prisma";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const VIEWER_ID = "71000000-0000-4000-8000-0000000000a1";
const OTHER_ID = "71000000-0000-4000-8000-0000000000b2";
const OUTSIDER_ID = "71000000-0000-4000-8000-0000000000c3";
const MATCH_ID = "71000000-0000-4000-8000-0000000000d4";
const BASE_TIME = Date.parse("2026-01-01T00:00:00.000Z");

type FakeMessage = { id: string; matchId: string; senderId: string; body: string; createdAt: Date };

const userFindUnique = prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>;
const matchFindUnique = prisma.match.findUnique as unknown as ReturnType<typeof vi.fn>;
const attemptFindFirst = prisma.faceCheckAttempt.findFirst as unknown as ReturnType<typeof vi.fn>;
const blockFindFirst = prisma.memberBlock.findFirst as unknown as ReturnType<typeof vi.fn>;

let messages: FakeMessage[] = [];
let matchRow: Record<string, unknown> | null = null;

function buildMessages(count: number): FakeMessage[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `msg-${String(index + 1).padStart(3, "0")}`,
    matchId: MATCH_ID,
    senderId: index % 2 === 0 ? VIEWER_ID : OTHER_ID,
    body: `synthetic message ${index + 1}`,
    createdAt: new Date(BASE_TIME + index * 1000),
  }));
}

type OrderEntry = Record<string, "asc" | "desc">;

// Honours the orderBy (object or array, applied in sequence) and take (positive or negative)
// that the route passes for the messages relation, the way Prisma would.
function selectMessages(args: { orderBy?: OrderEntry | OrderEntry[]; take?: number } | undefined): FakeMessage[] {
  const order = args?.orderBy ? (Array.isArray(args.orderBy) ? args.orderBy : [args.orderBy]) : [];
  const keys = order.flatMap((entry) => Object.entries(entry));
  const sorted = [...messages].sort((left, right) => {
    for (const [field, direction] of keys) {
      const l = (left as any)[field];
      const r = (right as any)[field];
      const lv = l instanceof Date ? l.getTime() : l;
      const rv = r instanceof Date ? r.getTime() : r;
      if (lv < rv) return direction === "asc" ? -1 : 1;
      if (lv > rv) return direction === "asc" ? 1 : -1;
    }
    return 0;
  });
  const take = args?.take;
  if (typeof take !== "number") return sorted;
  return take >= 0 ? sorted.slice(0, take) : sorted.slice(take);
}

function getMessages(viewerId: string, query: Record<string, unknown> = {}) {
  const token = jwt.sign({ sub: viewerId }, JWT_SECRET);
  return request(createApp())
    .get("/v1/matches/chat/messages")
    .set("Authorization", `Bearer ${token}`)
    .query({ email: "viewer@example.test", matchId: MATCH_ID, ...query });
}

// Same request with exactly the query given (no default email), as current web clients send it.
function getMessagesWithQuery(viewerId: string, query: Record<string, unknown>) {
  const token = jwt.sign({ sub: viewerId }, JWT_SECRET);
  return request(createApp())
    .get("/v1/matches/chat/messages")
    .set("Authorization", `Bearer ${token}`)
    .query(query);
}

describe("GET /v1/matches/chat/messages", () => {
  const savedFaceCheckMode = process.env.FACE_CHECK_MODE;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.FACE_CHECK_MODE = "required_for_messaging";
    messages = buildMessages(105);
    matchRow = {
      id: MATCH_ID,
      a: VIEWER_ID,
      b: OTHER_ID,
      status: "chat_open",
      aChatConfirmedAt: new Date(BASE_TIME),
      bChatConfirmedAt: new Date(BASE_TIME),
      chatOpenedAt: new Date(BASE_TIME),
      // Already in the past: only "has at least one message" keeps the window open.
      closesAt: new Date(BASE_TIME + 60_000),
    };

    userFindUnique.mockImplementation(async (args: any) => {
      const id = args?.where?.id;
      if (![VIEWER_ID, OTHER_ID, OUTSIDER_ID].includes(id)) return null;
      return {
        id,
        email: `${id}@example.test`,
        launchRiskFlags: null,
        selfieStatus: "approved",
        faceCheckStatus: "passed",
        faceCheckPassedAt: new Date(BASE_TIME),
        faceCheckModeOverride: null,
        faceCheckLastReason: null,
        faceDuplicateRiskScore: null,
        solicitationStrikes: 0,
        lastSolicitationAt: null,
        profile: { bio: null },
      };
    });
    attemptFindFirst.mockResolvedValue(null);
    blockFindFirst.mockResolvedValue(null);
    matchFindUnique.mockImplementation(async (args: any) => {
      if (!matchRow || args?.where?.id !== matchRow.id) return null;
      return { ...matchRow, messages: selectMessages(args?.include?.messages) };
    });

    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (savedFaceCheckMode === undefined) delete process.env.FACE_CHECK_MODE;
    else process.env.FACE_CHECK_MODE = savedFaceCheckMode;
  });

  it("returns the newest 100 of 105 messages, oldest first, ending with the newest", async () => {
    const res = await getMessages(VIEWER_ID);

    expect(res.status).toBe(200);
    const ids = res.body.messages.map((m: { id: string }) => m.id);
    expect(ids).toHaveLength(100);
    expect(ids).toEqual(messages.slice(5).map((m) => m.id));
    expect(ids).not.toContain("msg-001");
    expect(ids[ids.length - 1]).toBe("msg-105");
    const times = res.body.messages.map((m: { createdAt: string }) => Date.parse(m.createdAt));
    expect(times).toEqual([...times].sort((l, r) => l - r));
    expect(res.body.messages[0]).toEqual({
      id: "msg-006",
      senderId: OTHER_ID,
      body: "synthetic message 6",
      createdAt: new Date(BASE_TIME + 5000).toISOString(),
      isYou: false,
    });
    expect(res.body.chat).toEqual({
      matchId: MATCH_ID,
      youConfirmed: true,
      themConfirmed: true,
      canChat: true,
      chatOpenedAt: new Date(BASE_TIME).toISOString(),
      closesAt: new Date(BASE_TIME + 60_000).toISOString(),
      windowClosed: false,
    });
  });

  it("with limit=2 returns the last two messages in ascending order", async () => {
    const res = await getMessages(VIEWER_ID, { limit: 2 });

    expect(res.status).toBe(200);
    expect(res.body.messages.map((m: { id: string }) => m.id)).toEqual(["msg-104", "msg-105"]);
  });

  it("returns every message in ascending order when there are fewer than the limit", async () => {
    messages = buildMessages(3);

    const res = await getMessages(VIEWER_ID);

    expect(res.status).toBe(200);
    expect(res.body.messages.map((m: { id: string }) => m.id)).toEqual(["msg-001", "msg-002", "msg-003"]);
  });

  it("orders messages sharing a createdAt by id, the same way on every request", async () => {
    const tied = new Date(BASE_TIME + 999_000);
    messages = [
      ...buildMessages(3),
      // Stored out of id order so only an explicit id tie-break gives a stable result.
      { id: "msg-tie-b", matchId: MATCH_ID, senderId: OTHER_ID, body: "tie b", createdAt: tied },
      { id: "msg-tie-a", matchId: MATCH_ID, senderId: VIEWER_ID, body: "tie a", createdAt: tied },
    ];

    const first = await getMessages(VIEWER_ID, { limit: 4 });
    messages.reverse();
    const second = await getMessages(VIEWER_ID, { limit: 4 });

    const expected = ["msg-002", "msg-003", "msg-tie-a", "msg-tie-b"];
    expect(first.body.messages.map((m: { id: string }) => m.id)).toEqual(expected);
    expect(second.body.messages.map((m: { id: string }) => m.id)).toEqual(expected);
  });

  it("returns an empty list and the unchanged chat state for a match with no messages", async () => {
    messages = [];

    const res = await getMessages(VIEWER_ID);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      chat: {
        matchId: MATCH_ID,
        youConfirmed: true,
        themConfirmed: true,
        // closesAt has passed and nothing was sent, so the intro window is closed.
        canChat: false,
        chatOpenedAt: new Date(BASE_TIME).toISOString(),
        closesAt: new Date(BASE_TIME + 60_000).toISOString(),
        windowClosed: true,
      },
      messages: [],
      nextCursor: null,
    });
  });

  it("still answers 403 to a member who is not part of the match", async () => {
    const res = await getMessages(OUTSIDER_ID);

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ ok: false, error: "not_part_of_match" });
  });

  it("still answers 404 for an unknown match", async () => {
    const res = await getMessages(VIEWER_ID, { matchId: "71000000-0000-4000-8000-0000000000ff" });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ ok: false, error: "match_not_found" });
  });

  describe("email in the query", () => {
    it("returns the messages when no email is sent (the viewer comes from the session)", async () => {
      messages = buildMessages(3);

      const res = await getMessagesWithQuery(VIEWER_ID, { matchId: MATCH_ID });

      expect({ status: res.status, body: res.body }).toMatchObject({ status: 200, body: { ok: true } });
      expect(res.body.messages.map((m: { id: string }) => m.id)).toEqual(["msg-001", "msg-002", "msg-003"]);
    });

    it("honours limit when no email is sent", async () => {
      const res = await getMessagesWithQuery(VIEWER_ID, { matchId: MATCH_ID, limit: 2 });

      expect(res.status).toBe(200);
      expect(res.body.messages.map((m: { id: string }) => m.id)).toEqual(["msg-104", "msg-105"]);
    });

    it("still accepts a valid email from older clients", async () => {
      messages = buildMessages(3);

      const res = await getMessagesWithQuery(VIEWER_ID, { email: "viewer@example.test", matchId: MATCH_ID });

      expect(res.status).toBe(200);
      expect(res.body.messages.map((m: { id: string }) => m.id)).toEqual(["msg-001", "msg-002", "msg-003"]);
    });

    it.each([["not-an-email"], [""], ["   "]])("still rejects an invalid email value %j", async (email) => {
      const res = await getMessagesWithQuery(VIEWER_ID, { email, matchId: MATCH_ID });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      expect(Object.keys(res.body.error.details.fields)).toEqual(["email"]);
      // The member-block guard reads only the match's two member ids before validation runs;
      // the route itself must reject the request without loading any messages.
      expect(matchFindUnique.mock.calls.some(([args]) => args?.include?.messages)).toBe(false);
    });

    it("still requires matchId", async () => {
      const res = await getMessagesWithQuery(VIEWER_ID, {});

      expect(res.status).toBe(400);
      expect(matchFindUnique).not.toHaveBeenCalled();
    });

    // validate() replaces .strict() with .passthrough() unless VALIDATION_STRICT_MODE=1 (read
    // once at module load), so by default an unknown key is let through, before and after.
    it("treats an unknown extra key the same as before (passthrough in the default mode)", async () => {
      messages = buildMessages(3);

      const withEmail = await getMessagesWithQuery(VIEWER_ID, {
        email: "viewer@example.test",
        matchId: MATCH_ID,
        unexpected: "1",
      });
      expect(withEmail.status).toBe(200);

      const res = await getMessagesWithQuery(VIEWER_ID, { matchId: MATCH_ID, unexpected: "1" });

      expect(res.status).toBe(200);
      expect(res.body.messages).toHaveLength(3);
    });
  });
});
