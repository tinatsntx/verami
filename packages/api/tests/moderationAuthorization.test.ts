import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import router from "../src/routes/moderation";
import { prisma } from "../src/lib/prisma";
import { env } from "../src/config/env";
import { featureFlags } from "../src/featureFlags/sdk";
import { createReport } from "../src/services/reportService";

vi.mock("../src/services/sessionRegistry", () => ({ ensureSessionActive: async () => undefined }));
vi.mock("../src/events/eventBus", () => ({ publishEvent: vi.fn() }));
vi.mock("../src/analytics/dashboards", () => ({ recordSafetyKpi: vi.fn() }));

const member = "synthetic-member";
const other = "synthetic-other";
const operatorKey = "synthetic-operator-key";
const originalKey = env.ADMIN_API_TOKEN;
const originalIps = env.ADMIN_IP_ALLOWLIST;
const bearer = `Bearer ${jwt.sign({ sub: member, roles: ["admin"] }, env.JWT_SECRETS[0])}`;
const app = express();
app.use(express.json()); app.use(router);
app.use((_error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(500).json({ error: "invalid request" });
});
beforeEach(() => {
  vi.clearAllMocks();
  env.ADMIN_API_TOKEN = operatorKey; env.ADMIN_IP_ALLOWLIST = [];
  vi.spyOn(featureFlags, "isEnabled").mockResolvedValue(true);
  vi.mocked(prisma.moderationEvent.create).mockImplementation(async ({ data }: any) => ({ id: "synthetic-event", ...data }));
  vi.mocked(prisma.riskScore.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.riskScore.upsert).mockImplementation(async ({ create }: any) => ({ ...create, updatedAt: new Date() }));
  vi.mocked(prisma.report.create).mockResolvedValue({ id: "synthetic-report" } as any);
  vi.mocked(prisma.userBlock.upsert).mockResolvedValue({} as any);
});
afterEach(() => { env.ADMIN_API_TOKEN = originalKey; env.ADMIN_IP_ALLOWLIST = originalIps; vi.restoreAllMocks(); });
const post = (body: object) => request(app).post("/moderation/events").set("Authorization", bearer).send(body);
function expectNoRiskWrites() {
  expect(prisma.moderationEvent.create).not.toHaveBeenCalled();
  expect(prisma.riskScore.upsert).not.toHaveBeenCalled();
}

describe("moderation decision operator boundary", () => {
  it.each([
    { userId: other, type: "velocity", manualScore: 1 },
    { userId: other, type: "image", imageLabels: ["child"] },
    { userId: other, type: "text", text: "I will kill you" },
    { userId: other, type: "report", text: "synthetic report" },
    { userId: other, type: "block" },
    { type: "text", manualScore: 1 },
    { type: "text", manualScore: 0 },
    { userId: member, type: "text", manualScore: 0.5 },
  ])("denies member-supplied risk decisions without operator proof: %j", async (body) => {
    await post(body).expect(403);
    expectNoRiskWrites();
  });
  it("rejects wrong operator proof and disallowed operator IP", async () => {
    await post({ userId: other, type: "velocity", manualScore: 1 }).set("X-Admin-Token", "incorrect").expect(403);
    env.ADMIN_IP_ALLOWLIST = ["192.0.2.10"];
    await post({ userId: other, type: "image", imageLabels: ["child"] }).set("X-Admin-Token", operatorKey).expect(403);
    expectNoRiskWrites();
  });
  it("fails closed for privileged input when operator access is unconfigured", async () => {
    env.ADMIN_API_TOKEN = undefined;
    await post({ type: "text", manualScore: 0 }).expect(501);
    expectNoRiskWrites();
  });
  it("requires valid member authentication even with operator proof", async () => {
    await request(app).post("/moderation/events").set("X-Admin-Token", operatorKey)
      .send({ userId: other, type: "text", manualScore: 1 }).expect(401);
    await request(app).post("/moderation/events").set("Authorization", "Bearer invalid").set("X-Admin-Token", operatorKey)
      .send({ userId: other, type: "text", manualScore: 1 }).expect(401);
    expectNoRiskWrites();
  });
  it("preserves authenticated operator decisions and the existing response", async () => {
    const response = await post({ userId: other, type: "velocity", manualScore: 1 }).set("X-Admin-Token", operatorKey).expect(201);
    expect(response.body.data).toMatchObject({ action: "restrict", riskStatus: "restricted" });
    expect(prisma.moderationEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: other, score: 1 }) }));
    expect(prisma.riskScore.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: other } }));
  });
  it.each([undefined, member])("preserves ordinary self text checks without configured operator access: %s", async (userId) => {
    env.ADMIN_API_TOKEN = undefined;
    const response = await post({ userId, type: "text", text: "Hello, happy to meet you!", acknowledged: true }).expect(201);
    expect(response.body.data.action).toBe("allow");
    expect(prisma.moderationEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: member }) }));
  });
  it("retains feature gating before privileged decisions", async () => {
    vi.mocked(featureFlags.isEnabled).mockResolvedValue(false);
    await post({ userId: other, type: "velocity", manualScore: 1 }).set("X-Admin-Token", operatorKey).expect(403);
    expectNoRiskWrites();
  });
  it("keeps risk-summary reads scoped to the member", async () => {
    await request(app).get(`/risk/${other}`).set("Authorization", bearer).expect(403);
    await request(app).get(`/risk/${member}`).set("Authorization", bearer).expect(200);
  });
  it("preserves dedicated user blocking and trusted report moderation against another account", async () => {
    env.ADMIN_API_TOKEN = undefined;
    await request(app).post("/moderation/block").set("Authorization", bearer).send({ targetUserId: other, reason: "synthetic boundary control" }).expect(201);
    await createReport({ reporterId: member, subjectUserId: other, reason: "synthetic report control" });
    expect(prisma.userBlock.upsert).toHaveBeenCalled();
    expect(prisma.report.create).toHaveBeenCalled();
    expect(prisma.moderationEvent.create).toHaveBeenCalledTimes(2);
  });
});
