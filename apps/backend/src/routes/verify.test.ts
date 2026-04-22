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
  },
}));

const originalNodeEnv = process.env.NODE_ENV;

describe("verify routes", () => {
  beforeEach(() => {
    process.env.NODE_ENV = "test";
    vi.clearAllMocks();
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
      return;
    }

    process.env.NODE_ENV = originalNodeEnv;
  });

  it("starts without auth and requires an email", async () => {
    const app = createApp();
    const response = await request(app).post("/v1/verify/start").send({}).expect(400);

    expect(response.body).toMatchObject({
      ok: false,
      error: "missing email",
    });
  });

  it("completes the mock verification flow", async () => {
    const app = createApp();
    const email = "test@example.com";

    // 1. Start verification
    const startRes = await request(app)
      .post("/v1/verify/start")
      .send({ email })
      .expect(200);

    expect(startRes.body.ok).toBe(true);
    expect(startRes.body.mode).toBe("mock");
    const token = startRes.body.token;
    expect(token).toBeDefined();
    expect(typeof token).toBe("string");
    expect(token).toMatch(/^[0-9a-f]{40}$/);

    // 2. Complete verification
    (prisma.conciergeSnapshot.findUnique as any).mockResolvedValue(null);
    (prisma.conciergeSnapshot.create as any).mockResolvedValue({ email, data: {} });

    const completeRes = await request(app)
      .post("/v1/verify/mock/complete")
      .send({ token })
      .expect(200);

    expect(completeRes.body.ok).toBe(true);
    expect(completeRes.body.verified).toBe(true);
    expect(prisma.conciergeSnapshot.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "test@example.com",
        }),
      })
    );
  });

  it("fails to complete with invalid token", async () => {
    const app = createApp();
    const response = await request(app)
      .post("/v1/verify/mock/complete")
      .send({ token: "invalid-token" })
      .expect(400);

    expect(response.body).toMatchObject({
      ok: false,
      error: "invalid token",
    });
  });
});
