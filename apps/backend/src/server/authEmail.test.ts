import express from "express";
import request from "supertest";
import type { Request } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";

const sendMock = vi.fn();
const notifyNewAccountSignupMock = vi.fn();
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

describe("auth email routes", () => {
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
        id: "user-1",
        verified: false,
        verificationEmailSentAt: null,
      });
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
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
  });

  it("does not mount the debug email sender in production", async () => {
    process.env.NODE_ENV = "production";

    const { mountEmailRoutes } = await import("./authEmail.js");
    const app = express();
    mountEmailRoutes(app);

    await request(app).get("/api/_debug/ping-email").query({ to: "debug@example.com" }).expect(404);
    expect(sendMock).not.toHaveBeenCalled();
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
});
