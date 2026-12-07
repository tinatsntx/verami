import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

// Exercises the atomic cooldown claim against real Postgres row locking.
// Only SendGrid and Turnstile are mocked; Prisma is the real client.

const sendMock = vi.hoisted(() => vi.fn());

vi.mock("@sendgrid/mail", () => ({
  default: {
    setApiKey: vi.fn(),
    send: sendMock,
  },
}));

vi.mock("../services/turnstile", () => ({
  isTurnstileEnabled: () => true,
  verifyTurnstileToken: vi.fn(async () => ({ enabled: true, success: true, reason: null, errorCodes: [] })),
}));

const PARALLEL = 5;

describeDb("email verification cooldown (DB-backed)", () => {
  const createdEmails: string[] = [];

  function syntheticEmail(label: string) {
    const email = `authemail-${label}-${randomUUID()}@example.com`;
    createdEmails.push(email);
    return email;
  }

  function sendsTo(email: string) {
    return sendMock.mock.calls.filter((call) => call[0]?.to === email);
  }

  beforeAll(async () => {
    process.env.EMAIL_JWT_SECRET = process.env.EMAIL_JWT_SECRET || "email-secret-for-db-tests";
    delete process.env.SIGNUP_NOTIFICATION_EMAILS;
    delete process.env.ADMIN_SIGNUP_NOTIFICATION_EMAILS;
    delete process.env.ADMIN_EMAILS;
    delete process.env.ADMIN_EMAIL;
    vi.stubEnv("ENABLE_CSRF", "false");
    await ensureDatabaseReady();
  });

  afterEach(() => {
    sendMock.mockReset();
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    if (createdEmails.length) {
      await prisma.user.deleteMany({ where: { email: { in: createdEmails } } });
    }
  });

  async function fireParallel(email: string, routes: string[]) {
    const { createApp } = await import("../app.js");
    const app = createApp();
    return Promise.all(
      Array.from({ length: PARALLEL }, (_, index) =>
        request(app)
          .post(routes[index % routes.length]!)
          .set("x-turnstile-token", "synthetic-turnstile-token")
          .send({ email }),
      ),
    );
  }

  function expectOneWinner(responses: request.Response[], email: string) {
    expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
    const limited = responses.filter((response) => response.status === 429);
    expect(limited).toHaveLength(PARALLEL - 1);
    for (const response of limited) {
      expect(response.body).toEqual({ error: "cooldown_active", retryInMs: expect.any(Number) });
      expect(response.headers["retry-after"]).toBeDefined();
    }
    expect(sendsTo(email)).toHaveLength(1);
  }

  it("sends exactly once when parallel requests race to create a new address", async () => {
    sendMock.mockResolvedValue(undefined);
    const email = syntheticEmail("new");

    const responses = await fireParallel(email, ["/api/auth/request-email"]);

    expectOneWinner(responses, email);
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });

  it("sends exactly once when parallel requests race on an existing unverified address", async () => {
    sendMock.mockResolvedValue(undefined);
    const email = syntheticEmail("existing");
    await prisma.user.create({
      data: { email, verified: false, verificationEmailSentAt: new Date(Date.now() - 10 * 60 * 1000) },
    });

    const responses = await fireParallel(email, ["/api/auth/request-email", "/api/auth/resend-email"]);

    expectOneWinner(responses, email);
    const row = await prisma.user.findUnique({ where: { email }, select: { verificationEmailSentAt: true } });
    expect(row?.verificationEmailSentAt).not.toBeNull();
    expect(Date.now() - row!.verificationEmailSentAt!.getTime()).toBeLessThan(60 * 1000);
  });
});
