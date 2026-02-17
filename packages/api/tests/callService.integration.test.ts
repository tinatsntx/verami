import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CallSignalType, CallStatus } from "@prisma/client";
import {
  __setCallServicePrismaClientForTests,
  createCallSession,
  endCallSession,
  issueCallToken,
  recordFeedback,
  recordSignal
} from "../src/services/callService";
import { featureFlags } from "../src/featureFlags/sdk";
import * as eventBus from "../src/events/eventBus";
import { env } from "../src/config/env";

const matches = new Map<string, { id: string; userAId: string; userBId: string; status: string }>();
const calls = new Map<string, any>();

const prismaMock = {
  match: {
    findUnique: vi.fn()
  },
  callSession: {
    findFirst: vi.fn(),
    create: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn()
  },
  callSignal: {
    create: vi.fn()
  },
  callFeedback: {
    upsert: vi.fn()
  },
  $transaction: vi.fn()
};

const matchRecord = {
  id: "match_1",
  userAId: "user_a",
  userBId: "user_b",
  status: "pending"
};

describe("call service integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    prismaMock.match.findUnique.mockReset();
    prismaMock.callSession.findFirst.mockReset();
    prismaMock.callSession.create.mockReset();
    prismaMock.callSession.findUnique.mockReset();
    prismaMock.callSession.update.mockReset();
    prismaMock.callSignal.create.mockReset();
    prismaMock.callFeedback.upsert.mockReset();
    prismaMock.$transaction.mockReset();
    vi.spyOn(featureFlags, "isEnabled").mockResolvedValue(true);
    vi.spyOn(eventBus, "publishEvent").mockImplementation(() => {});
    matches.clear();
    calls.clear();
    matches.set("match_1", matchRecord as any);

    prismaMock.match.findUnique.mockImplementation(async ({ where }: any) => {
      return matches.get(where.id) ?? null;
    });
    prismaMock.callSession.findFirst.mockImplementation(async ({ where }: any) => {
      for (const call of calls.values()) {
        if (call.matchId === where.matchId && where.status.in.includes(call.status)) {
          return call;
        }
      }
      return null;
    });
    prismaMock.callSession.create.mockImplementation(async ({ data }: any) => {
      const record = {
        id: `call_${calls.size + 1}`,
        ...data,
        status: CallStatus.ringing,
        startedAt: null,
        createdAt: new Date()
      };
      calls.set(record.id, record);
      return record as any;
    });
    prismaMock.callSession.findUnique.mockImplementation(async ({ where }: any) => {
      return calls.get(where.id) ?? null;
    });
    prismaMock.callSession.update.mockImplementation(async ({ where, data }: any) => {
      const current = calls.get(where.id);
      if (!current) throw new Error("Call not found");
      const updated = { ...current, ...data };
      calls.set(where.id, updated);
      return updated as any;
    });
    prismaMock.callSignal.create.mockImplementation(async ({ data }: any) => data);
    prismaMock.callFeedback.upsert.mockImplementation(async ({ where, create, update }: any) => {
      return { id: "feedback_1", where, create, update } as any;
    });
    prismaMock.$transaction.mockImplementation(async (input: any) => {
      if (typeof input === "function") {
        return input({ callSignal: prismaMock.callSignal, callSession: prismaMock.callSession });
      }
      if (Array.isArray(input)) {
        return Promise.all(input);
      }
      return input;
    });
    __setCallServicePrismaClientForTests(prismaMock as any);
  });

  afterEach(() => {
    __setCallServicePrismaClientForTests();
  });

  test("creates call session with TURN credentials", async () => {
    const result = await createCallSession({ userId: "user_a", matchId: matchRecord.id });
    expect(result.callId).toBeDefined();
    expect(result.peerUserId).toBe("user_b");
    expect(result.signalingUrl).toBe(env.RTC_SIGNALING_URL);
    expect(result.iceServers.length).toBeGreaterThan(0);
  });

  test("issues participant tokens and records answer signal", async () => {
    const session = await createCallSession({ userId: "user_a", matchId: matchRecord.id });

    const token = await issueCallToken(session.callId, "user_b");
    expect(token.token).toMatch(/\./);

    await recordSignal({
      callId: session.callId,
      senderId: "user_b",
      type: CallSignalType.answer,
      payload: { sdp: "test", type: "answer" }
    });
    const call = calls.get(session.callId);
    expect(call?.status).toBe(CallStatus.active);
  });

  test("ends calls and captures feedback", async () => {
    const session = await createCallSession({ userId: "user_a", matchId: matchRecord.id });
    // simulate active call
    await prismaMock.callSession.update({
      where: { id: session.callId },
      data: { status: CallStatus.active, startedAt: new Date(Date.now() - 5000), createdAt: new Date(Date.now() - 6000) }
    });
    const result = await endCallSession({ callId: session.callId, userId: "user_a", reason: "completed" });
    expect(result.status).toBe(CallStatus.completed);

    await recordFeedback({ callId: session.callId, userId: "user_a", rating: 5, notes: "Great call" });
    // no throw implies success
  });
});
