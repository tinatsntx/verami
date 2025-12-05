import { beforeEach, describe, expect, test, vi } from "vitest";
import { CallSignalType, CallStatus } from "@prisma/client";

vi.mock("@prisma/client", () => ({
  CallStatus: {
    pending: "pending",
    ringing: "ringing",
    active: "active",
    completed: "completed",
    cancelled: "cancelled",
    failed: "failed"
  },
  CallSignalType: {
    offer: "offer",
    answer: "answer",
    candidate: "candidate"
  },
  Prisma: {
    InputJsonValue: Object
  }
}));

const matches = new Map<string, { id: string; userAId: string; userBId: string }>();
const calls = new Map<string, any>();
const signals: any[] = [];
const feedback: any[] = [];
const reports: any[] = [];

vi.mock("../src/lib/prisma", () => {
  const prisma = {
    match: {
      findUnique: async ({ where }: any) => matches.get(where.id) ?? null
    },
    callSession: {
      findFirst: async ({ where }: any) => {
        for (const call of calls.values()) {
          if (call.matchId === where.matchId && where.status.in.includes(call.status)) {
            return call;
          }
        }
        return null;
      },
      create: async ({ data }: any) => {
        const record = {
          id: `call_${calls.size + 1}`,
          ...data,
          status: CallStatus.ringing,
          participants: [],
          turnUsername: data.turnUsername ?? "user",
          turnPassword: data.turnPassword ?? "pass"
        };
        calls.set(record.id, record);
        return record;
      },
      findUnique: async ({ where }: any) => calls.get(where.id) ?? null,
      update: async ({ where, data }: any) => {
        const current = calls.get(where.id);
        if (!current) throw new Error("Call not found");
        const updated = { ...current, ...data };
        calls.set(where.id, updated);
        return updated;
      }
    },
    callSignal: {
      create: async ({ data }: any) => {
        signals.push(data);
        return data;
      }
    },
    callFeedback: {
      upsert: async ({ where, create, update }: any) => {
        const existing = feedback.find((entry) => entry.callId === where.callId && entry.userId === where.userId);
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        feedback.push(create);
        return create;
      }
    },
    report: {
      create: async ({ data }: any) => {
        reports.push({ id: `report_${reports.length + 1}`, ...data });
        return reports[reports.length - 1];
      }
    },
    $transaction: async (cb: any) => {
      return cb({
        callSignal: prisma.callSignal,
        callSession: prisma.callSession
      });
    }
  };
  return { prisma };
});

vi.mock("../src/services/moderationService", () => ({
  processModerationEvent: vi.fn().mockResolvedValue({
    action: "allow",
    score: 0,
    riskScore: 0,
    riskStatus: "ok",
    nudges: [],
    flags: []
  })
}));

import { createCallSession, recordSignal, endCallSession, recordFeedback } from "../src/services/callService";
import { createReport } from "../src/services/reportService";
import { featureFlags } from "../src/featureFlags/sdk";
import { prisma } from "../src/lib/prisma";

describe("call flow e2e", () => {
  beforeEach(() => {
    matches.clear();
    calls.clear();
    signals.length = 0;
    feedback.length = 0;
    reports.length = 0;
    matches.set("match_1", { id: "match_1", userAId: "user_a", userBId: "user_b" });
    vi.spyOn(featureFlags, "isEnabled").mockResolvedValue(true);
  });

  test("start -> signal -> end -> feedback -> report", async () => {
    const session = await createCallSession({ userId: "user_a", matchId: "match_1" });
    expect(session.callId).toBeDefined();

    await recordSignal({
      callId: session.callId,
      senderId: "user_a",
      type: CallSignalType.offer,
      payload: { sdp: "offer" }
    });
    await recordSignal({
      callId: session.callId,
      senderId: "user_b",
      type: CallSignalType.answer,
      payload: { sdp: "answer" }
    });

    const ended = await endCallSession({ callId: session.callId, userId: "user_a", reason: "completed" });
    expect(ended.status).toBe(CallStatus.completed);

    await recordFeedback({ callId: session.callId, userId: "user_a", rating: 5, notes: "Great" });
    expect(feedback).toHaveLength(1);

    const report = await createReport({
      reporterId: "user_b",
      callId: session.callId,
      reason: "follow_up",
      notes: "Minor quality issue"
    });
    expect(report.id).toMatch(/report_/);
    expect(reports).toHaveLength(1);
  });
});
