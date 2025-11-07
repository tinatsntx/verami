import { beforeEach, describe, expect, test, vi } from "vitest";
import { CallSignalType, CallStatus } from "@prisma/client";
import {
  createCallSession,
  issueCallToken,
  recordSignal,
  endCallSession,
  recordFeedback
} from "../src/services/callService";
import { prisma } from "../src/lib/prisma";
import { featureFlags } from "../src/featureFlags/sdk";
import * as eventBus from "../src/events/eventBus";
import { env } from "../src/config/env";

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
  });

  test("creates call session with TURN credentials", async () => {
    vi.spyOn(prisma.match, "findUnique").mockResolvedValue(matchRecord as any);
    vi.spyOn(prisma.callSession, "findFirst").mockResolvedValue(null as any);
    vi.spyOn(prisma.callSession, "create").mockResolvedValue({
      id: "call_1",
      matchId: matchRecord.id,
      initiatorId: "user_a",
      receiverId: "user_b",
      turnUsername: "username",
      turnPassword: "password"
    } as any);

    const result = await createCallSession({ userId: "user_a", matchId: matchRecord.id });
    expect(result.callId).toBe("call_1");
    expect(result.peerUserId).toBe("user_b");
    expect(result.signalingUrl).toBe(env.RTC_SIGNALING_URL);
    expect(result.iceServers.length).toBeGreaterThan(0);
  });

  test("issues participant tokens and records answer signal", async () => {
    vi.spyOn(prisma.callSession, "findFirst").mockResolvedValue(null as any);
    vi.spyOn(prisma.callSession, "create").mockResolvedValue({
      id: "call_1",
      matchId: matchRecord.id,
      initiatorId: "user_a",
      receiverId: "user_b",
      turnUsername: "user",
      turnPassword: "pass"
    } as any);
    vi.spyOn(prisma.match, "findUnique").mockResolvedValue(matchRecord as any);
    await createCallSession({ userId: "user_a", matchId: matchRecord.id });

    vi.spyOn(prisma.callSession, "findUnique").mockResolvedValue({
      id: "call_1",
      initiatorId: "user_a",
      receiverId: "user_b",
      turnUsername: "user",
      turnPassword: "pass",
      status: CallStatus.ringing
    } as any);
    const token = await issueCallToken("call_1", "user_b");
    expect(token.token).toMatch(/\./);

    const tx = {
      callSignal: { create: vi.fn().mockResolvedValue({}) },
      callSession: { update: vi.fn().mockResolvedValue({}) }
    };
    vi.spyOn(prisma, "$transaction").mockImplementation(async (cb: any) => cb(tx));
    await recordSignal({
      callId: "call_1",
      senderId: "user_b",
      type: CallSignalType.answer,
      payload: { sdp: "test", type: "answer" }
    });
    expect(tx.callSession.update).toHaveBeenCalled();
  });

  test("ends calls and captures feedback", async () => {
    vi.spyOn(prisma.callSession, "findUnique").mockResolvedValue({
      id: "call_1",
      initiatorId: "user_a",
      receiverId: "user_b",
      status: CallStatus.active,
      startedAt: new Date(Date.now() - 5000),
      createdAt: new Date(Date.now() - 6000)
    } as any);
    const update = vi.spyOn(prisma.callSession, "update").mockResolvedValue({
      id: "call_1",
      status: CallStatus.completed
    } as any);
    const result = await endCallSession({ callId: "call_1", userId: "user_a", reason: "completed" });
    expect(update).toHaveBeenCalled();
    expect(result.status).toBe(CallStatus.completed);

    const upsert = vi.spyOn(prisma.callFeedback, "upsert").mockResolvedValue({
      id: "feedback_1"
    } as any);
    await recordFeedback({ callId: "call_1", userId: "user_a", rating: 5, notes: "Great call" });
    expect(upsert).toHaveBeenCalled();
  });
});
