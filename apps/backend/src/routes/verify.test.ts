import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";

vi.mock("../db/prisma", () => ({
  prisma: {
    conciergeSnapshot: {
      findUnique: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
    },
  },
}));

const JWT_SECRET = "test-jwt-secret";
const USER_A = { id: "60000000-0000-4000-8000-00000000000a", email: "alice@example.com" };
const USER_B = { id: "60000000-0000-4000-8000-00000000000b", email: "bob@example.com" };
const USERS = [USER_A, USER_B];

process.env.JWT_SECRET = JWT_SECRET;

const originalNodeEnv = process.env.NODE_ENV;
const originalVerifyMode = process.env.VERIFY_MODE;
const originalStubOverride = process.env.ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION;

function restoreEnv(key: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[key];
    return;
  }
  process.env[key] = value;
}

function bearerFor(user: { id: string }) {
  return `Bearer ${jwt.sign({ sub: user.id }, JWT_SECRET)}`;
}

function expectNoSnapshotAccess() {
  expect(prisma.conciergeSnapshot.create).not.toHaveBeenCalled();
  expect(prisma.conciergeSnapshot.update).not.toHaveBeenCalled();
  expect(prisma.conciergeSnapshot.findUnique).not.toHaveBeenCalled();
}

function startAs(app: ReturnType<typeof createApp>, user: { id: string }, body: object = {}) {
  return request(app).post("/v1/verify/start").set("Authorization", bearerFor(user)).send(body);
}

function completeAs(app: ReturnType<typeof createApp>, user: { id: string }, token: string) {
  return request(app)
    .post("/v1/verify/mock/complete")
    .set("Authorization", bearerFor(user))
    .send({ token });
}

describe("verify routes", () => {
  beforeEach(() => {
    process.env.NODE_ENV = "test";
    delete process.env.VERIFY_MODE;
    delete process.env.ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION;
    vi.clearAllMocks();
    (prisma.user.findUnique as any).mockImplementation(async (args: any) => {
      const match = USERS.find((user) => user.id === args?.where?.id);
      return match ? { id: match.id, email: match.email } : null;
    });
    (prisma.conciergeSnapshot.findUnique as any).mockResolvedValue(null);
    (prisma.conciergeSnapshot.create as any).mockResolvedValue({});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreEnv("NODE_ENV", originalNodeEnv);
    restoreEnv("VERIFY_MODE", originalVerifyMode);
    restoreEnv("ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION", originalStubOverride);
  });

  it("rejects anonymous start with 401", async () => {
    const app = createApp();
    const response = await request(app)
      .post("/v1/verify/start")
      .send({ email: "victim@example.com" })
      .expect(401);

    expect(response.body.error).toMatchObject({ code: "UNAUTHORIZED" });
    expectNoSnapshotAccess();
  });

  it("rejects anonymous mock completion with 401", async () => {
    const app = createApp();
    const response = await request(app)
      .post("/v1/verify/mock/complete")
      .send({ token: "a".repeat(40) })
      .expect(401);

    expect(response.body.error).toMatchObject({ code: "UNAUTHORIZED" });
    expectNoSnapshotAccess();
  });

  it("rejects anonymous status with 401", async () => {
    const app = createApp();
    const response = await request(app)
      .get("/v1/verify/status")
      .query({ email: "victim@example.com" })
      .expect(401);

    expect(response.body.error).toMatchObject({ code: "UNAUTHORIZED" });
    expectNoSnapshotAccess();
  });

  it("completes the mock verification flow for the signed-in user's own email", async () => {
    const app = createApp();

    // 1. Start verification (no email supplied: the account email is used)
    const startRes = await startAs(app, USER_A).expect(200);

    expect(startRes.body.ok).toBe(true);
    expect(startRes.body.mode).toBe("mock");
    const token = startRes.body.token;
    expect(typeof token).toBe("string");
    expect(token).toMatch(/^[0-9a-f]{40}$/);
    expect(startRes.body.completeUrl).toBe("/v1/verify/mock/complete");
    expect(startRes.body.completeUrl).not.toContain(token);

    // 2. Complete verification
    const completeRes = await completeAs(app, USER_A, token).expect(200);

    expect(completeRes.body.ok).toBe(true);
    expect(completeRes.body.verified).toBe(true);
    expect(typeof completeRes.body.verified_at).toBe("string");
    expect(prisma.conciergeSnapshot.create).toHaveBeenCalledTimes(1);
    expect(prisma.conciergeSnapshot.create).toHaveBeenCalledWith({
      data: {
        email: USER_A.email,
        data: { identity: { verified_today: true, verified_at: completeRes.body.verified_at } },
      },
    });

    // 3. Tokens are single-use
    await completeAs(app, USER_A, token).expect(400);
    expect(prisma.conciergeSnapshot.create).toHaveBeenCalledTimes(1);
  });

  it("accepts a supplied email that matches the signed-in user case-insensitively", async () => {
    const app = createApp();
    const startRes = await startAs(app, USER_A, { email: "  ALICE@Example.com " }).expect(200);

    await completeAs(app, USER_A, startRes.body.token).expect(200);
    expect(prisma.conciergeSnapshot.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ email: USER_A.email }) }),
    );
  });

  it("refuses to start for an email other than the signed-in user's", async () => {
    const app = createApp();
    const response = await startAs(app, USER_A, { email: USER_B.email }).expect(403);

    expect(response.body.error).toMatchObject({
      code: "FORBIDDEN",
      details: { reason: "verification_email_mismatch" },
    });
    expect(response.body.token).toBeUndefined();
    expectNoSnapshotAccess();
  });

  it("does not let user B complete a token started by user A", async () => {
    const app = createApp();
    const startRes = await startAs(app, USER_A).expect(200);
    const token = startRes.body.token;

    const stolen = await completeAs(app, USER_B, token).expect(400);
    expect(stolen.body).toMatchObject({ ok: false, error: "invalid token" });
    expectNoSnapshotAccess();

    // The owner can still complete their own flow afterwards.
    await completeAs(app, USER_A, token).expect(200);
    expect(prisma.conciergeSnapshot.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ email: USER_A.email }) }),
    );
  });

  it("rejects an expired token", async () => {
    const app = createApp();
    const startedAt = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(startedAt);
    const startRes = await startAs(app, USER_A).expect(200);

    nowSpy.mockReturnValue(startedAt + 10 * 60 * 1000 + 1);
    const response = await completeAs(app, USER_A, startRes.body.token).expect(400);

    expect(response.body).toMatchObject({ ok: false, error: "invalid token" });
    expectNoSnapshotAccess();
  });

  it("invalidates the previous token when the same user starts again", async () => {
    const app = createApp();
    const first = await startAs(app, USER_A).expect(200);
    const second = await startAs(app, USER_A).expect(200);
    expect(second.body.token).not.toBe(first.body.token);

    await completeAs(app, USER_A, first.body.token).expect(400);
    expectNoSnapshotAccess();

    await completeAs(app, USER_A, second.body.token).expect(200);
  });

  it("ignores a token supplied only in the query string", async () => {
    const app = createApp();
    const startRes = await startAs(app, USER_A).expect(200);

    await request(app)
      .post(`/v1/verify/mock/complete?token=${startRes.body.token}`)
      .set("Authorization", bearerFor(USER_A))
      .send({})
      .expect(400);
    expectNoSnapshotAccess();
  });

  it("fails to complete with invalid token", async () => {
    const app = createApp();
    const response = await completeAs(app, USER_A, "invalid-token").expect(400);

    expect(response.body).toMatchObject({
      ok: false,
      error: "invalid token",
    });
  });

  it("refuses mock start and completion in production unless the stub override is enabled", async () => {
    const app = createApp();
    const tokenStartedBeforeProduction = (await startAs(app, USER_A).expect(200)).body.token;

    process.env.NODE_ENV = "production";

    const startRes = await startAs(app, USER_A).expect(403);
    expect(startRes.body.error).toMatchObject({
      code: "FORBIDDEN",
      details: { reason: "mock_verification_disabled" },
    });
    expect(startRes.body.token).toBeUndefined();

    const completeRes = await completeAs(app, USER_A, tokenStartedBeforeProduction).expect(403);
    expect(completeRes.body.error).toMatchObject({
      code: "FORBIDDEN",
      details: { reason: "mock_verification_disabled" },
    });
    expectNoSnapshotAccess();

    process.env.ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION = "true";

    const allowedStart = await startAs(app, USER_A).expect(200);
    expect(allowedStart.body.mode).toBe("mock");
    await completeAs(app, USER_A, allowedStart.body.token).expect(200);
    expect(prisma.conciergeSnapshot.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ email: USER_A.email }) }),
    );
  });

  it("returns the signed-in user's own status without a query parameter", async () => {
    const app = createApp();
    (prisma.conciergeSnapshot.findUnique as any).mockResolvedValue({
      email: USER_A.email,
      data: { identity: { verified_today: true, verified_at: "2026-01-01T00:00:00.000Z" } },
    });

    const response = await request(app)
      .get("/v1/verify/status")
      .set("Authorization", bearerFor(USER_A))
      .expect(200);

    expect(response.body).toEqual({
      ok: true,
      verified_today: true,
      verified_at: "2026-01-01T00:00:00.000Z",
    });
    expect(prisma.conciergeSnapshot.findUnique).toHaveBeenCalledWith({ where: { email: USER_A.email } });
  });

  it("refuses status for another user's email", async () => {
    const app = createApp();
    const response = await request(app)
      .get("/v1/verify/status")
      .query({ email: USER_B.email })
      .set("Authorization", bearerFor(USER_A))
      .expect(403);

    expect(response.body.error).toMatchObject({
      details: { reason: "verification_email_mismatch" },
    });
    expectNoSnapshotAccess();
  });

  it("keeps the webhook reachable without sign-in", async () => {
    const app = createApp();
    const response = await request(app)
      .post("/v1/verify/webhook")
      .set("Content-Type", "application/json")
      .set("stripe-signature", "t=1,v1=invalid")
      .send(JSON.stringify({ type: "identity.verification_session.verified" }));

    expect(response.status).toBe(400);
    expect(response.body.ok).toBe(false);
    expectNoSnapshotAccess();
  });
});
