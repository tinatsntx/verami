import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeAll, afterAll, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const adminToken = jwt.sign({ sub: "admin-user", roles: ["admin"] }, JWT_SECRET);
const userToken = jwt.sign({ sub: "regular-user", roles: ["member"] }, JWT_SECRET);

describeDb("admin auth and audit", () => {
  const app = createApp();
  const targetUserId = "10000000-0000-0000-0000-000000000001";

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.user.upsert({
      where: { id: targetUserId },
      update: {},
      create: {
        id: targetUserId,
        email: "target@example.com",
        phoneVerified: true,
        selfieStatus: "pending",
        planStatus: "active_paid"
      }
    });
    await prisma.adminAudit.deleteMany({});
  });

  afterAll(async () => {
    await prisma.adminAudit.deleteMany({});
    await prisma.user.deleteMany({ where: { id: targetUserId } });
  });

  it("returns 401 without token", async () => {
    await request(app).post(`/api/admin/selfies/${targetUserId}/approve`).expect(401);
  });

  it("returns 403 for non-admin token", async () => {
    await request(app)
      .post(`/api/admin/selfies/${targetUserId}/approve`)
      .set("Authorization", `Bearer ${userToken}`)
      .expect(403);
  });

  it("allows admin token and writes audit log", async () => {
    const res = await request(app)
      .post(`/api/admin/selfies/${targetUserId}/approve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);
    expect(res.body.ok).toBe(true);

    const audit = await prisma.adminAudit.findFirst({
      where: { entityId: targetUserId, action: "selfie.approve" },
      orderBy: { createdAt: "desc" }
    });
    expect(audit).toBeTruthy();
    expect(audit?.actor).toBe("admin-user");
  });
});

