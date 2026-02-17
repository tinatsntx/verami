import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CallSignalType, CallStatus } from "@prisma/client";
import {
  __setCallServicePrismaClientForTests,
  createCallSession,
  endCallSession,
  recordFeedback,
  recordSignal
} from "../src/services/callService";
import { __setReportServicePrismaClientForTests, createReport } from "../src/services/reportService";
import { featureFlags } from "../src/featureFlags/sdk";
import * as eventBus from "../src/events/eventBus";

const matches = new Map<string, { id: string; userAId: string; userBId: string }>();
const calls = new Map<string, any>();
const signals: any[] = [];
const feedback: any[] = [];
const reports: any[] = [];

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
  report: {
    create: vi.fn()
  },
  $transaction: vi.fn()
};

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

describe("call flow e2e", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    prismaMock.match.findUnique.mockReset();
    prismaMock.callSession.findFirst.mockReset();
    prismaMock.callSession.create.mockReset();
    prismaMock.callSession.findUnique.mockReset();
    prismaMock.callSession.update.mockReset();
    prismaMock.callSignal.create.mockReset();
    prismaMock.callFeedback.upsert.mockReset();
    prismaMock.report.create.mockReset();
    prismaMock.$transaction.mockReset();
    matches.clear();
    calls.clear();
    signals.length = 0;
    feedback.length = 0;
    reports.length = 0;
    matches.set("match_1", { id: "match_1", userAId: "user_a", userBId: "user_b" });
    vi.spyOn(featureFlags, "isEnabled").mockResolvedValue(true);
    vi.spyOn(eventBus, "publishEvent").mockImplementation(() => {});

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
        participants: [],
        turnUsername: data.turnUsername ?? "user",
        turnPassword: data.turnPassword ?? "pass"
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
    prismaMock.callSignal.create.mockImplementation(async ({ data }: any) => {
      signals.push(data);
      return data;
    });
    prismaMock.callFeedback.upsert.mockImplementation(async ({ where, create, update }: any) => {
      const existing = feedback.find((entry) => entry.callId === where.callId && entry.userId === where.userId);
      if (existing) {
        Object.assign(existing, update);
        return existing as any;
      }
      feedback.push(create);
      return create as any;
    });
    prismaMock.report.create.mockImplementation(async ({ data }: any) => {
      reports.push({ id: `report_${reports.length + 1}`, ...data });
      return reports[reports.length - 1] as any;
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
    __setReportServicePrismaClientForTests(prismaMock as any);
  });

  afterEach(() => {
    __setCallServicePrismaClientForTests();
    __setReportServicePrismaClientForTests();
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
