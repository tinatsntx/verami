import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";

// Regression: the email routes used to be mounted in server.ts after
// createApp() returned, i.e. behind the catch-all `app.use("/", authGuard, ...)`,
// so GET /api/auth/verify answered 401 instead of redirecting. These tests
// build the real createApp() and assert the routes are reachable through it.

const sendMock = vi.hoisted(() => vi.fn());
const notifyNewAccountSignupMock = vi.hoisted(() => vi.fn());
const prismaMocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
  update: vi.fn(),
}));

vi.mock("@sendgrid/mail", () => ({
  default: {
    setApiKey: vi.fn(),
    send: sendMock,
  },
}));

vi.mock("../services/signupNotification", () => ({
  notifyNewAccountSignup: notifyNewAccountSignupMock,
}));

vi.mock("../db/prisma", () => ({
  prisma: {
    user: {
      findUnique: prismaMocks.findUnique,
      upsert: prismaMocks.upsert,
      update: prismaMocks.update,
    },
  },
}));

const ORIGINAL_ENV = { ...process.env };
const TEST_SECRET = "email-secret-for-create-app-tests";
const SYNTHETIC_EMAIL = "synthetic@example.com";

type Layer = {
  handle: unknown;
  route?: { path: string; methods: Record<string, boolean> };
};

async function buildApp() {
  const { createApp } = await import("../app.js");
  return createApp();
}

describe("email auth routes mounted by createApp()", () => {
  beforeEach(() => {
    vi.resetModules();
    sendMock.mockReset();
    sendMock.mockResolvedValue(undefined);
    notifyNewAccountSignupMock.mockReset();
    notifyNewAccountSignupMock.mockResolvedValue(false);
    prismaMocks.findUnique.mockReset();
    prismaMocks.findUnique.mockResolvedValue(null);
    prismaMocks.upsert.mockReset();
    prismaMocks.upsert.mockResolvedValue({
      id: "user-synthetic-1",
      verified: false,
      verificationEmailSentAt: null,
    });
    prismaMocks.update.mockReset();
    prismaMocks.update.mockResolvedValue({ intakeComplete: false });
    process.env = {
      ...ORIGINAL_ENV,
      NODE_ENV: "test",
      EMAIL_JWT_SECRET: TEST_SECRET,
      FRONTEND_ORIGIN: "https://www.verami.app",
      MAIL_FROM: "no-reply@verami.app",
    };
    delete process.env.ENABLE_CSRF;
    delete process.env.VERIFY_BASE_URL;
    delete process.env.APP_URL;
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("redirects GET /api/auth/verify without a token instead of answering 401", async () => {
    const app = await buildApp();

    const response = await request(app).get("/api/auth/verify");

    expect(response.status).toBe(302);
    expect(response.headers.location).toContain("verified=0");
    expect(prismaMocks.update).not.toHaveBeenCalled();
  });

  it("redirects GET /api/auth/verify with a garbage token to verified=0", async () => {
    const app = await buildApp();

    const response = await request(app).get("/api/auth/verify").query({ token: "not-a-real-jwt" });

    expect(response.status).toBe(302);
    expect(response.headers.location).toContain("verified=0");
    expect(prismaMocks.update).not.toHaveBeenCalled();
  });

  it("verifies a valid token and redirects with verified=1", async () => {
    const app = await buildApp();
    const token = jwt.sign({ sub: SYNTHETIC_EMAIL, purpose: "email-verify" }, TEST_SECRET, {
      expiresIn: "15m",
    });

    const response = await request(app).get("/api/auth/verify").query({ token });

    expect(response.status).toBe(302);
    expect(response.headers.location).toContain("verified=1");
    expect(prismaMocks.update).toHaveBeenCalledTimes(1);
    expect(prismaMocks.update.mock.calls[0]?.[0]).toMatchObject({
      where: { email: SYNTHETIC_EMAIL },
      data: { verified: true },
    });
  });

  it("still redirects GET /api/auth/verify when CSRF protection is enabled", async () => {
    process.env.ENABLE_CSRF = "true";
    const app = await buildApp();

    const response = await request(app).get("/api/auth/verify");

    expect(response.status).toBe(302);
    expect(response.headers.location).toContain("verified=0");
  });

  it("reaches POST /api/auth/request-email and validates the email", async () => {
    const app = await buildApp();

    const response = await request(app).post("/api/auth/request-email").send({ email: "not-an-email" });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "valid_email_required" });
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("sends one verification email for a valid synthetic address", async () => {
    const app = await buildApp();

    const response = await request(app).post("/api/auth/request-email").send({ email: SYNTHETIC_EMAIL });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock.mock.calls[0]?.[0]?.to).toBe(SYNTHETIC_EMAIL);
  });

  it("reaches POST /api/auth/resend-email", async () => {
    const app = await buildApp();

    const response = await request(app).post("/api/auth/resend-email").send({ email: "not-an-email" });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "valid_email_required" });
  });

  describe("on a SendGrid transport failure", () => {
    const SYNTHETIC_SECRET = "SG.synthetic-secret";
    let consoleError: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      // Transport-style failure: no `response`, but request config carrying the API key.
      sendMock.mockRejectedValue(
        Object.assign(new Error("connect ECONNREFUSED"), {
          code: "ECONNREFUSED",
          config: { headers: { Authorization: `Bearer ${SYNTHETIC_SECRET}` } },
        }),
      );
      consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      consoleError.mockRestore();
    });

    function expectNoSecretLeak(response: request.Response) {
      expect(response.status).toBe(500);
      expect(response.body).toEqual({ error: "send_failed" });
      expect(response.text).not.toContain(SYNTHETIC_SECRET);
      expect(consoleError).toHaveBeenCalled();
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain(SYNTHETIC_SECRET);
    }

    it("POST /api/auth/request-email answers send_failed without leaking the API key", async () => {
      const app = await buildApp();

      const response = await request(app).post("/api/auth/request-email").send({ email: SYNTHETIC_EMAIL });

      expect(sendMock).toHaveBeenCalledTimes(1);
      expectNoSecretLeak(response);
    });

    it("POST /api/auth/resend-email answers send_failed without leaking the API key", async () => {
      prismaMocks.findUnique.mockResolvedValue({
        verified: false,
        verificationEmailSentAt: new Date(Date.now() - 10 * 60 * 1000),
      });
      const app = await buildApp();

      const response = await request(app).post("/api/auth/resend-email").send({ email: SYNTHETIC_EMAIL });

      expect(sendMock).toHaveBeenCalledTimes(1);
      expectNoSecretLeak(response);
    });
  });

  it("keeps protected routes behind the auth guard", async () => {
    const app = await buildApp();

    const response = await request(app).get("/me");

    expect(response.status).toBe(401);
  });

  it("mounts GET /api/auth/verify exactly once, ahead of the catch-all auth guard", async () => {
    const app = await buildApp();
    const { meRouter } = await import("../routes/me.js");
    const stack = ((app as any)._router?.stack ?? []) as Layer[];

    const verifyIndexes = stack
      .map((layer, index) => (layer.route?.path === "/api/auth/verify" && layer.route.methods.get ? index : -1))
      .filter((index) => index >= 0);
    const meRouterIndex = stack.findIndex((layer) => layer.handle === meRouter);

    expect(verifyIndexes).toHaveLength(1);
    expect(meRouterIndex).toBeGreaterThan(-1);
    // `app.use("/", authGuard, trackActivity, meRouter)` registers three layers;
    // the verify route must come before the first of them.
    expect(verifyIndexes[0]).toBeLessThan(meRouterIndex - 2);
  });
});
