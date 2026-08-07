import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeAll, afterAll, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

describeDb("GET /me", () => {
  const app = createApp();
  const userId = "20000000-0000-0000-0000-000000000001";
  const token = jwt.sign({ sub: userId }, JWT_SECRET);

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.user.upsert({
      where: { id: userId },
      update: {},
      create: {
        id: userId,
        email: "me@example.com",
        phoneNumber: "+15555550123",
        phoneVerified: true,
        phoneVerifiedAt: new Date(),
        selfieStatus: "approved",
        planStatus: "active_paid"
      }
    });
    await prisma.intakeDraft.upsert({
      where: { userId },
      create: {
        userId,
        status: "DRAFT",
        currentStep: "preferences",
        payload: {
          account: { email: "me@example.com" },
          review: { notesForMatchmaker: "must not leave the draft endpoint" },
        },
      },
      update: {
        status: "DRAFT",
        currentStep: "preferences",
        payload: {
          account: { email: "me@example.com" },
          review: { notesForMatchmaker: "must not leave the draft endpoint" },
        },
      },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("returns 401 without token", async () => {
    await request(app).get("/me").expect(401);
  });

  it("returns session payload with token", async () => {
    const res = await request(app).get("/me").set("Authorization", `Bearer ${token}`).expect(200);
    expect(res.body?.user?.id).toBe(userId);
    expect(res.body?.user?.email).toBe("me@example.com");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body?.intake).toMatchObject({
      id: `${userId}:intake-draft`,
      status: "DRAFT",
      currentStep: "preferences",
    });
    expect(res.body?.intake).not.toHaveProperty("payload");
  });
});

