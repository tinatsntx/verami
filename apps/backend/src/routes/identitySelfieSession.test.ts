import request from "supertest";
import jwt from "jsonwebtoken";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

describeDb("POST /api/identity/selfie/session", () => {
  const app = createApp();
  const userId = "20000000-0000-0000-0000-000000000002";
  const token = jwt.sign({ sub: userId }, JWT_SECRET);

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.user.upsert({
      where: { id: userId },
      update: {},
      create: {
        id: userId,
        email: "selfie-session@example.com",
      },
    });
  });

  afterAll(async () => {
    await prisma.selfieVerificationSession.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("returns captureUrl based on Origin", async () => {
    const origin = "https://duet-concierge-web.onrender.com";
    const res = await request(app)
      .post("/api/identity/selfie/session")
      .set("Authorization", `Bearer ${token}`)
      .set("Origin", origin)
      .send({})
      .expect(200);

    expect(res.body?.ok).toBe(true);
    expect(typeof res.body?.token).toBe("string");
    expect(typeof res.body?.captureUrl).toBe("string");
    expect((res.body.captureUrl as string).startsWith(`${origin}/verify/selfie?token=`)).toBe(true);
    expect(res.body.captureUrl).toContain(encodeURIComponent(res.body.token));
  });
});

