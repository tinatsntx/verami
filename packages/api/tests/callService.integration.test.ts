import { beforeEach, describe, expect, test, vi } from "vitest";
import { CallSignalType, CallStatus } from "@prisma/client";
import {
  createCallSession,
  issueCallToken,
  recordSignal,
  endCallSession,
  recordFeedback
} from "../src/services/callService";
import { featureFlags } from "../src/featureFlags/sdk";
import * as eventBus from "../src/events/eventBus";
import { env } from "../src/config/env";

const matches = new Map<string, { id: string; userAId: string; userBId: string; status: string }>();
const calls = new Map<string, any>();

import { prisma } from "../src/lib/prisma";

const matchRecord = {
  id: "match_1",
  userAId: "user_a",
  userBId: "user_b",
  status: "pending"
};

describe("call service integration", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(featureFlags, "isEnabled").mockResolvedValue(true);
    vi.spyOn(eventBus, "publishEvent").mockImplementation(() => {});
    matches.clear();
    calls.clear();
    matches.set("match_1", matchRecord as any);

    vi.spyOn(prisma.match, "findUnique").mockImplementation(async ({ where }: any) => {
      return matches.get(where.id) ?? null;
    });
    vi.spyOn(prisma.callSession, "findFirst").mockImplementation(async ({ where }: any) => {
      for (const call of calls.values()) {
        if (call.matchId === where.matchId && where.status.in.includes(call.status)) {
          return call;
        }
      }
      return null;
    });
    vi.spyOn(prisma.callSession, "create").mockImplementation(async ({ data }: any) => {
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
    vi.spyOn(prisma.callSession, "findUnique").mockImplementation(async ({ where }: any) => {
      return calls.get(where.id) ?? null;
    });
    vi.spyOn(prisma.callSession, "update").mockImplementation(async ({ where, data }: any) => {
      const current = calls.get(where.id);
      if (!current) throw new Error("Call not found");
      const updated = { ...current, ...data };
      calls.set(where.id, updated);
      return updated as any;
    });
    vi.spyOn(prisma.callSignal, "create").mockImplementation(async ({ data }: any) => data);
    vi.spyOn(prisma.callFeedback, "upsert").mockImplementation(async ({ where, create, update }: any) => {
      return { id: "feedback_1", where, create, update } as any;
    });
    vi.spyOn(prisma, "$transaction").mockImplementation(async (input: any) => {
      if (typeof input === "function") {
        return input({ callSignal: prisma.callSignal, callSession: prisma.callSession });
      }
      if (Array.isArray(input)) {
        return Promise.all(input);
      }
      return input;
    });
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
    const call = await prisma.callSession.findUnique({ where: { id: session.callId } });
    expect(call?.status).toBe(CallStatus.active);
  });

  test("ends calls and captures feedback", async () => {
    const session = await createCallSession({ userId: "user_a", matchId: matchRecord.id });
    // simulate active call
    await prisma.callSession.update({
      where: { id: session.callId },
      data: { status: CallStatus.active, startedAt: new Date(Date.now() - 5000), createdAt: new Date(Date.now() - 6000) }
    });
    const result = await endCallSession({ callId: session.callId, userId: "user_a", reason: "completed" });
    expect(result.status).toBe(CallStatus.completed);

    await recordFeedback({ callId: session.callId, userId: "user_a", rating: 5, notes: "Great call" });
    // no throw implies success
  });
});
