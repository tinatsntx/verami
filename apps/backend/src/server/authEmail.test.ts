import express from "express";
import request from "supertest";
import type { Request } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";

const sendMock = vi.fn();
const notifyNewAccountSignupMock = vi.fn();
const prismaMocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  create: vi.fn(),
  updateMany: vi.fn(),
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
      create: prismaMocks.create,
      updateMany: prismaMocks.updateMany,
      update: prismaMocks.update,
    },
  },
}));

const ORIGINAL_ENV = { ...process.env };

describe("auth email routes", () => {
  beforeEach(() => {
    vi.resetModules();
    sendMock.mockReset();
    sendMock.mockResolvedValue(undefined);
    notifyNewAccountSignupMock.mockReset();
    notifyNewAccountSignupMock.mockResolvedValue(false);
    prismaMocks.findUnique.mockReset();
    prismaMocks.findUnique.mockResolvedValue(null);
    prismaMocks.create.mockReset();
    prismaMocks.create.mockResolvedValue({
      id: "user-1",
      verified: false,
      verificationEmailSentAt: null,
    });
    prismaMocks.updateMany.mockReset();
    prismaMocks.updateMany.mockResolvedValue({ count: 1 });
    prismaMocks.update.mockReset();
    prismaMocks.update.mockResolvedValue({});
    process.env = {
      ...ORIGINAL_ENV,
      EMAIL_JWT_SECRET: "email-secret-for-tests",
      MAIL_FROM: "no-reply@verami.app",
    };
    delete process.env.SIGNUP_NOTIFICATION_EMAILS;
    delete process.env.ADMIN_SIGNUP_NOTIFICATION_EMAILS;
    delete process.env.ADMIN_EMAILS;
    delete process.env.ADMIN_EMAIL;
    delete process.env.TURNSTILE_SECRET_KEY;
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.unstubAllGlobals();
  });

  it("does not mount the debug email sender in production", async () => {
    process.env.NODE_ENV = "production";

    const { mountEmailRoutes } = await import("./authEmail.js");
    const app = express();
    mountEmailRoutes(app);

    await request(app).get("/api/_debug/ping-email").query({ to: "debug@example.com" }).expect(404);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it.each([
    ["unset", undefined],
    ["staging", "staging"],
  ])("does not mount the debug email sender when NODE_ENV is %s", async (_label, nodeEnv) => {
    if (nodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = nodeEnv;
    }

    const { mountEmailRoutes } = await import("./authEmail.js");
    const app = express();
    mountEmailRoutes(app);

    await request(app).get("/api/_debug/ping-email").query({ to: "debug@example.com" }).expect(404);
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("mounts the debug email sender when NODE_ENV is test", async () => {
    process.env.NODE_ENV = "test";

    const { mountEmailRoutes } = await import("./authEmail.js");
    const app = express();
    mountEmailRoutes(app);

    await request(app).get("/api/_debug/ping-email").query({ to: "debug@example.com" }).expect(200);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  it("does not leak transport error details from the debug email sender", async () => {
    process.env.NODE_ENV = "test";
    sendMock.mockRejectedValueOnce(
      Object.assign(new Error("connect ECONNREFUSED"), {
        code: "ECONNREFUSED",
        config: { headers: { Authorization: "Bearer SG.synthetic-secret" } },
      }),
    );
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const { mountEmailRoutes } = await import("./authEmail.js");
      const app = express();
      mountEmailRoutes(app);

      const response = await request(app).get("/api/_debug/ping-email").query({ to: "debug@example.com" });

      expect(response.status).toBe(500);
      expect(response.body).toEqual({ error: "send_failed" });
      expect(response.text).not.toContain("SG.synthetic-secret");
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain("SG.synthetic-secret");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("does not derive verification links from the request host", async () => {
    process.env.NODE_ENV = "test";
    delete process.env.VERIFY_BASE_URL;
    process.env.FRONTEND_ORIGIN = "https://www.verami.app";

    const { mountEmailRoutes, resolveVerifyBaseUrl } = await import("./authEmail.js");
    const app = express();
    mountEmailRoutes(app);

    await request(app)
      .post("/api/auth/request-email")
      .set("Host", "evil.example")
      .send({ email: "person@example.com" })
      .expect(200);

    expect(resolveVerifyBaseUrl({ get: () => "evil.example" } as unknown as Request)).toBe("https://www.verami.app");
    expect(sendMock).toHaveBeenCalledTimes(1);
    const html = sendMock.mock.calls[0]?.[0]?.html as string;
    expect(html).toContain("https://www.verami.app/api/auth/verify");
    expect(html).not.toContain("evil.example");
  });

  it("notifies admins once when request-email creates the account", async () => {
    process.env.NODE_ENV = "test";

    const { mountEmailRoutes } = await import("./authEmail.js");
    const app = express();
    mountEmailRoutes(app);

    await request(app).post("/api/auth/request-email").send({ email: "NewUser@Example.com" }).expect(200);

    expect(notifyNewAccountSignupMock).toHaveBeenCalledWith({
      email: "newuser@example.com",
      userId: "user-1",
      source: "email_verification_request",
    });
  });

  it("does not send a second signup notice after email verification completes", async () => {
    process.env.NODE_ENV = "test";
    prismaMocks.findUnique.mockResolvedValueOnce({ id: "user-1" });
    prismaMocks.update.mockResolvedValueOnce({
      intakeComplete: false,
    });

    const { mountEmailRoutes } = await import("./authEmail.js");
    const app = express();
    mountEmailRoutes(app);
    const token = jwt.sign({ sub: "newuser@example.com", purpose: "email-verify" }, process.env.EMAIL_JWT_SECRET!, {
      expiresIn: "15m",
    });

    await request(app).get("/api/auth/verify").query({ token }).expect(302);

    expect(notifyNewAccountSignupMock).not.toHaveBeenCalled();
  });

  describe("Turnstile in production", () => {
    async function buildProductionApp() {
      const { mountEmailRoutes } = await import("./authEmail.js");
      const { errorHandler } = await import("../middleware/errors.js");
      const app = express();
      mountEmailRoutes(app);
      app.use(errorHandler({ error: () => {} }));
      return app;
    }

    function expectNoDbCalls() {
      expect(prismaMocks.findUnique).not.toHaveBeenCalled();
      expect(prismaMocks.create).not.toHaveBeenCalled();
      expect(prismaMocks.updateMany).not.toHaveBeenCalled();
      expect(prismaMocks.update).not.toHaveBeenCalled();
    }

    it.each(["/api/auth/request-email", "/api/auth/resend-email"])(
      "%s fails closed with 503 when TURNSTILE_SECRET_KEY is unset",
      async (route) => {
        process.env.NODE_ENV = "production";
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);

        try {
          const app = await buildProductionApp();

          const response = await request(app)
            .post(route)
            .set("x-turnstile-token", "synthetic-turnstile-token")
            .send({ email: "person@example.com" });

          expect(response.status).toBe(503);
          expect(response.body).toEqual({ error: "verification_unavailable" });
          expect(JSON.stringify(consoleError.mock.calls)).toContain("TURNSTILE_SECRET_KEY");
          expect(sendMock).not.toHaveBeenCalled();
          expect(fetchMock).not.toHaveBeenCalled();
          expectNoDbCalls();
        } finally {
          consoleError.mockRestore();
        }
      },
    );

    it("treats a whitespace-only TURNSTILE_SECRET_KEY as unset", async () => {
      process.env.NODE_ENV = "production";
      process.env.TURNSTILE_SECRET_KEY = "   ";
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

      try {
        const app = await buildProductionApp();

        const response = await request(app).post("/api/auth/request-email").send({ email: "person@example.com" });

        expect(response.status).toBe(503);
        expect(sendMock).not.toHaveBeenCalled();
      } finally {
        consoleError.mockRestore();
      }
    });

    it("requires a token in production when TURNSTILE_SECRET_KEY is set", async () => {
      process.env.NODE_ENV = "production";
      process.env.TURNSTILE_SECRET_KEY = "synthetic-turnstile-secret";

      const app = await buildProductionApp();

      const response = await request(app).post("/api/auth/resend-email").send({ email: "person@example.com" });

      expect(response.status).toBe(400);
      expect(response.body.error).toMatchObject({
        code: "VALIDATION_ERROR",
        message: "Complete the security check and try again.",
        details: { reason: "turnstile_required" },
      });
      expect(sendMock).not.toHaveBeenCalled();
      expectNoDbCalls();
    });

    it("sends in production once a valid token is verified", async () => {
      process.env.NODE_ENV = "production";
      process.env.TURNSTILE_SECRET_KEY = "synthetic-turnstile-secret";
      const fetchMock = vi.fn(async () =>
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
      vi.stubGlobal("fetch", fetchMock);

      const app = await buildProductionApp();

      const response = await request(app)
        .post("/api/auth/request-email")
        .set("x-turnstile-token", "synthetic-turnstile-token")
        .send({ email: "person@example.com" });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ok: true });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(sendMock).toHaveBeenCalledTimes(1);
    });
  });

  it("does not send to an already-verified address but still claims the cooldown slot", async () => {
    process.env.NODE_ENV = "test";
    prismaMocks.findUnique.mockResolvedValue({ id: "user-1", verified: true, verificationEmailSentAt: null });

    const { mountEmailRoutes } = await import("./authEmail.js");
    const app = express();
    mountEmailRoutes(app);

    const response = await request(app).post("/api/auth/request-email").send({ email: "person@example.com" });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
    expect(sendMock).not.toHaveBeenCalled();
    expect(prismaMocks.create).not.toHaveBeenCalled();
    expect(prismaMocks.updateMany).toHaveBeenCalledTimes(1);
    expect(notifyNewAccountSignupMock).not.toHaveBeenCalled();
  });

  it("recovers from a concurrent create (P2002) without notifying twice", async () => {
    process.env.NODE_ENV = "test";
    prismaMocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "user-winner", verified: false, verificationEmailSentAt: null });
    prismaMocks.create.mockRejectedValueOnce(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }));

    const { mountEmailRoutes } = await import("./authEmail.js");
    const app = express();
    mountEmailRoutes(app);

    const response = await request(app).post("/api/auth/request-email").send({ email: "person@example.com" });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(notifyNewAccountSignupMock).not.toHaveBeenCalled();
  });
});
