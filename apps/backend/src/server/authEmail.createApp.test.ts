import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import jwt from "jsonwebtoken";

// Regression: the email routes used to be mounted in server.ts after
// createApp() returned, i.e. behind the catch-all `app.use("/", authGuard, ...)`,
// so GET /api/auth/verify answered 401 instead of redirecting. These tests
// build the real createApp() and assert the routes are reachable through it.

const sendMock = vi.hoisted(() => vi.fn());
const notifyNewAccountSignupMock = vi.hoisted(() => vi.fn());
// In-memory stand-in for prisma.user. Each method yields once (so parallel
// requests interleave) and then evaluates its WHERE and applies its write
// synchronously, which is how a single conditional UPDATE behaves in Postgres.
const fakeDb = vi.hoisted(() => {
  type Row = {
    id: string;
    email: string;
    verified: boolean;
    verificationEmailSentAt: Date | null;
    intakeComplete: boolean;
  };
  type SentAtFilter = Date | null | { lt: Date };
  type Where = {
    email: string;
    verificationEmailSentAt?: SentAtFilter;
    OR?: Array<{ verificationEmailSentAt: SentAtFilter }>;
  };
  const rows = new Map<string, Row>();
  let seq = 0;
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
  const pick = (row: Row, select?: Record<string, boolean>) =>
    select
      ? Object.fromEntries(Object.keys(select).filter((key) => select[key]).map((key) => [key, row[key as keyof Row]]))
      : { ...row };
  const sentAtMatches = (value: Date | null, filter: SentAtFilter) => {
    if (filter === null) return value === null;
    if (filter instanceof Date) return value !== null && value.getTime() === filter.getTime();
    return value !== null && value.getTime() < filter.lt.getTime();
  };
  const matches = (row: Row, where: Where) => {
    if (row.email !== where.email) return false;
    if ("verificationEmailSentAt" in where && !sentAtMatches(row.verificationEmailSentAt, where.verificationEmailSentAt!)) {
      return false;
    }
    if (where.OR && !where.OR.some((clause) => sentAtMatches(row.verificationEmailSentAt, clause.verificationEmailSentAt))) {
      return false;
    }
    return true;
  };
  const prismaError = (code: string) => Object.assign(new Error(code), { code });
  return {
    rows,
    reset() {
      rows.clear();
      seq = 0;
    },
    seed(row: Partial<Row> & { email: string }) {
      seq += 1;
      const full: Row = {
        id: `user-synthetic-${seq}`,
        verified: false,
        verificationEmailSentAt: null,
        intakeComplete: false,
        ...row,
      };
      rows.set(full.email, full);
      return full;
    },
    async findUnique(args: { where: { email: string }; select?: Record<string, boolean> }) {
      await tick();
      const row = rows.get(args.where.email);
      return row ? pick(row, args.select) : null;
    },
    async create(args: { data: { email: string; verified?: boolean }; select?: Record<string, boolean> }) {
      await tick();
      if (rows.has(args.data.email)) throw prismaError("P2002");
      seq += 1;
      const row: Row = {
        id: `user-synthetic-${seq}`,
        email: args.data.email,
        verified: args.data.verified ?? false,
        verificationEmailSentAt: null,
        intakeComplete: false,
      };
      rows.set(row.email, row);
      return pick(row, args.select);
    },
    async updateMany(args: { where: Where; data: Partial<Row> }) {
      await tick();
      let count = 0;
      for (const row of rows.values()) {
        if (matches(row, args.where)) {
          Object.assign(row, args.data);
          count += 1;
        }
      }
      return { count };
    },
    async update(args: { where: { email: string }; data: Partial<Row>; select?: Record<string, boolean> }) {
      await tick();
      const row = rows.get(args.where.email);
      if (!row) throw prismaError("P2025");
      Object.assign(row, args.data);
      return pick(row, args.select);
    },
  };
});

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
const TEST_SECRET = "email-secret-for-create-app-tests";
const SYNTHETIC_EMAIL = "synthetic@example.com";
const TURNSTILE_SECRET = "synthetic-turnstile-secret";
const VALID_TURNSTILE_TOKEN = "synthetic-turnstile-token-valid";
const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

function sendsTo(email: string) {
  return sendMock.mock.calls.filter((call) => call[0]?.to === email);
}

function prismaCallCount() {
  return (
    prismaMocks.findUnique.mock.calls.length +
    prismaMocks.create.mock.calls.length +
    prismaMocks.updateMany.mock.calls.length +
    prismaMocks.update.mock.calls.length
  );
}

// Cloudflare siteverify stand-in: only VALID_TURNSTILE_TOKEN passes.
function stubTurnstileFetch() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== TURNSTILE_VERIFY_URL) {
      throw new Error(`unexpected fetch in test: ${String(input)}`);
    }
    const params = new URLSearchParams(String(init?.body ?? ""));
    const ok = params.get("secret") === TURNSTILE_SECRET && params.get("response") === VALID_TURNSTILE_TOKEN;
    return new Response(JSON.stringify(ok ? { success: true } : { success: false, "error-codes": ["invalid-input-response"] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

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
    fakeDb.reset();
    prismaMocks.findUnique.mockReset().mockImplementation(fakeDb.findUnique);
    prismaMocks.create.mockReset().mockImplementation(fakeDb.create);
    prismaMocks.updateMany.mockReset().mockImplementation(fakeDb.updateMany);
    prismaMocks.update.mockReset().mockImplementation(fakeDb.update);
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
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.SIGNUP_NOTIFICATION_EMAILS;
    delete process.env.ADMIN_SIGNUP_NOTIFICATION_EMAILS;
    delete process.env.ADMIN_EMAILS;
    delete process.env.ADMIN_EMAIL;
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.unstubAllGlobals();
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
    fakeDb.seed({ email: SYNTHETIC_EMAIL });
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
      fakeDb.seed({ email: SYNTHETIC_EMAIL, verificationEmailSentAt: new Date(Date.now() - 10 * 60 * 1000) });
      const app = await buildApp();

      const response = await request(app).post("/api/auth/resend-email").send({ email: SYNTHETIC_EMAIL });

      expect(sendMock).toHaveBeenCalledTimes(1);
      expectNoSecretLeak(response);
    });
  });

  const EMAIL_ROUTES = ["/api/auth/request-email", "/api/auth/resend-email"] as const;

  describe("Turnstile with TURNSTILE_SECRET_KEY set", () => {
    let fetchMock: ReturnType<typeof stubTurnstileFetch>;

    beforeEach(() => {
      process.env.TURNSTILE_SECRET_KEY = TURNSTILE_SECRET;
      fetchMock = stubTurnstileFetch();
    });

    function expectTurnstileRejection(response: request.Response, reason: string) {
      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({
        error: {
          code: "VALIDATION_ERROR",
          message: "Complete the security check and try again.",
          details: {
            reason,
            retryable: false,
            fields: { turnstileToken: ["Complete the security check and try again."] },
          },
        },
      });
      expect(prismaCallCount()).toBe(0);
      expect(sendMock).not.toHaveBeenCalled();
    }

    it.each(EMAIL_ROUTES)("%s rejects a missing token with turnstile_required before touching the DB", async (route) => {
      const app = await buildApp();

      const response = await request(app).post(route).send({ email: SYNTHETIC_EMAIL });

      expectTurnstileRejection(response, "turnstile_required");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each(EMAIL_ROUTES)("%s rejects an invalid token with turnstile_failed before touching the DB", async (route) => {
      const app = await buildApp();

      const response = await request(app)
        .post(route)
        .set("x-turnstile-token", "synthetic-turnstile-token-invalid")
        .send({ email: SYNTHETIC_EMAIL });

      expectTurnstileRejection(response, "turnstile_failed");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each(EMAIL_ROUTES)("%s sends one email with a valid header token", async (route) => {
      const app = await buildApp();

      const response = await request(app)
        .post(route)
        .set("x-turnstile-token", VALID_TURNSTILE_TOKEN)
        .send({ email: SYNTHETIC_EMAIL });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ok: true });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(sendsTo(SYNTHETIC_EMAIL)).toHaveLength(1);
    });

    it("accepts a valid token from the JSON body", async () => {
      const app = await buildApp();

      const response = await request(app)
        .post("/api/auth/request-email")
        .send({ email: SYNTHETIC_EMAIL, turnstileToken: VALID_TURNSTILE_TOKEN });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ ok: true });
      expect(sendsTo(SYNTHETIC_EMAIL)).toHaveLength(1);
    });
  });

  it("allows requests without a token in the test env when TURNSTILE_SECRET_KEY is unset", async () => {
    const fetchMock = stubTurnstileFetch();
    const app = await buildApp();

    const response = await request(app).post("/api/auth/request-email").send({ email: SYNTHETIC_EMAIL });

    expect(response.status).toBe(200);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(sendsTo(SYNTHETIC_EMAIL)).toHaveLength(1);
  });

  describe("resend cooldown under concurrency", () => {
    const PARALLEL = 5;

    function expectOneWinner(responses: request.Response[], email: string) {
      const ok = responses.filter((response) => response.status === 200);
      const limited = responses.filter((response) => response.status === 429);
      expect(ok).toHaveLength(1);
      expect(ok[0]?.body).toEqual({ ok: true });
      expect(limited).toHaveLength(PARALLEL - 1);
      for (const response of limited) {
        expect(response.body).toEqual({ error: "cooldown_active", retryInMs: expect.any(Number) });
        expect(response.body.retryInMs).toBeGreaterThan(0);
        expect(response.body.retryInMs).toBeLessThanOrEqual(2 * 60 * 1000);
        expect(response.headers["retry-after"]).toBe(String(Math.ceil(response.body.retryInMs / 1000)));
      }
      expect(sendsTo(email)).toHaveLength(1);
    }

    it("sends exactly once for parallel requests on a brand-new address", async () => {
      const app = await buildApp();

      const responses = await Promise.all(
        Array.from({ length: PARALLEL }, () => request(app).post("/api/auth/request-email").send({ email: SYNTHETIC_EMAIL })),
      );

      expectOneWinner(responses, SYNTHETIC_EMAIL);
      // Racing creates collapse onto one row, and only that creation notifies admins.
      expect(fakeDb.rows.size).toBe(1);
      expect(notifyNewAccountSignupMock).toHaveBeenCalledTimes(1);
    });

    it("sends exactly once for parallel requests across both routes on an existing unverified address", async () => {
      fakeDb.seed({ email: SYNTHETIC_EMAIL, verificationEmailSentAt: new Date(Date.now() - 10 * 60 * 1000) });
      const app = await buildApp();

      const responses = await Promise.all(
        Array.from({ length: PARALLEL }, (_, index) =>
          request(app)
            .post(EMAIL_ROUTES[index % EMAIL_ROUTES.length]!)
            .send({ email: SYNTHETIC_EMAIL }),
        ),
      );

      expectOneWinner(responses, SYNTHETIC_EMAIL);
      expect(notifyNewAccountSignupMock).not.toHaveBeenCalled();
    });
  });

  describe("send failure", () => {
    let consoleError: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
      consoleError.mockRestore();
    });

    it("releases the cooldown slot so the next request can send", async () => {
      sendMock.mockRejectedValueOnce(Object.assign(new Error("synthetic send failure"), { code: "ESYNTH" }));
      const app = await buildApp();

      const failed = await request(app).post("/api/auth/request-email").send({ email: SYNTHETIC_EMAIL });
      expect(failed.status).toBe(500);
      expect(failed.body).toEqual({ error: "send_failed" });
      expect(fakeDb.rows.get(SYNTHETIC_EMAIL)?.verificationEmailSentAt).toBeNull();

      const retried = await request(app).post("/api/auth/resend-email").send({ email: SYNTHETIC_EMAIL });
      expect(retried.status).toBe(200);
      expect(retried.body).toEqual({ ok: true });
      expect(sendsTo(SYNTHETIC_EMAIL)).toHaveLength(2);
    });

    it("restores the previous expired timestamp rather than leaving the claim in place", async () => {
      const previous = new Date(Date.now() - 10 * 60 * 1000);
      fakeDb.seed({ email: SYNTHETIC_EMAIL, verificationEmailSentAt: previous });
      sendMock.mockRejectedValueOnce(new Error("synthetic send failure"));
      const app = await buildApp();

      const failed = await request(app).post("/api/auth/resend-email").send({ email: SYNTHETIC_EMAIL });

      expect(failed.status).toBe(500);
      expect(fakeDb.rows.get(SYNTHETIC_EMAIL)?.verificationEmailSentAt?.getTime()).toBe(previous.getTime());
    });
  });

  describe("non-enumerating responses", () => {
    const NEW_EMAIL = "enum-new@example.com";
    const UNVERIFIED_EMAIL = "enum-unverified@example.com";
    const VERIFIED_EMAIL = "enum-verified@example.com";

    beforeEach(() => {
      fakeDb.seed({ email: UNVERIFIED_EMAIL });
      fakeDb.seed({ email: VERIFIED_EMAIL, verified: true });
    });

    function shape(response: request.Response) {
      return { status: response.status, body: response.body };
    }

    it.each(EMAIL_ROUTES)("%s answers identically for new, unverified and verified addresses", async (route) => {
      const app = await buildApp();

      const first = await Promise.all(
        [NEW_EMAIL, UNVERIFIED_EMAIL, VERIFIED_EMAIL].map((email) => request(app).post(route).send({ email })),
      );
      for (const response of first) {
        expect(shape(response)).toEqual({ status: 200, body: { ok: true } });
      }

      expect(sendsTo(NEW_EMAIL)).toHaveLength(1);
      expect(sendsTo(UNVERIFIED_EMAIL)).toHaveLength(1);
      expect(sendsTo(VERIFIED_EMAIL)).toHaveLength(0);
      expect(notifyNewAccountSignupMock).toHaveBeenCalledTimes(1);
      expect(notifyNewAccountSignupMock.mock.calls[0]?.[0]).toMatchObject({ email: NEW_EMAIL });

      // The cooldown applies to verified addresses too, so a quick repeat
      // doesn't separate them either.
      const second = await Promise.all(
        [NEW_EMAIL, UNVERIFIED_EMAIL, VERIFIED_EMAIL].map((email) => request(app).post(route).send({ email })),
      );
      for (const response of second) {
        expect(response.status).toBe(429);
        expect(Object.keys(response.body).sort()).toEqual(["error", "retryInMs"]);
        expect(response.body.error).toBe("cooldown_active");
        expect(response.headers["retry-after"]).toBeDefined();
      }
      expect(sendMock).toHaveBeenCalledTimes(2);
    });

    it("no longer answers 404 on resend for an unknown address", async () => {
      const app = await buildApp();

      const response = await request(app).post("/api/auth/resend-email").send({ email: NEW_EMAIL });

      expect(shape(response)).toEqual({ status: 200, body: { ok: true } });
      expect(fakeDb.rows.has(NEW_EMAIL)).toBe(true);
      expect(sendsTo(NEW_EMAIL)).toHaveLength(1);
    });

    it("never includes an alreadyVerified field", async () => {
      const app = await buildApp();

      const response = await request(app).post("/api/auth/request-email").send({ email: VERIFIED_EMAIL });

      expect(response.body).not.toHaveProperty("alreadyVerified");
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
