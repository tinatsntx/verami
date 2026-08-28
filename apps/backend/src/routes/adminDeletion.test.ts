import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { hashDeletedIdentity } from "../services/deletedIdentity";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

describeDb("admin account deletion revocation", () => {
  const app = createApp();
  const adminId = "4f000000-0000-4000-8000-000000000001";
  const targetId = "4f000000-0000-4000-8000-000000000002";
  const targetEmail = "admin-deletion-target@example.com";
  const adminToken = jwt.sign({ sub: adminId, roles: ["admin"] }, JWT_SECRET);
  const staleTargetToken = jwt.sign({ sub: targetEmail, email: targetEmail }, JWT_SECRET);

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.accountDeletionRequest.deleteMany({ where: { userId: targetId } });
    await prisma.adminAudit.deleteMany({ where: { entityType: "user", entityId: targetId } });
    await prisma.user.createMany({
      data: [
        { id: adminId, email: "admin-deletion-operator@example.com" },
        { id: targetId, email: targetEmail },
      ],
      skipDuplicates: true,
    });
  });

  afterAll(async () => {
    await prisma.accountDeletionRequest.deleteMany({ where: { userId: targetId } });
    await prisma.adminAudit.deleteMany({ where: { entityType: "user", entityId: targetId } });
    await prisma.user.deleteMany({ where: { id: { in: [adminId, targetId] } } });
  });

  it("records a completed identity tombstone and rejects a stale email bearer", async () => {
    await request(app)
      .post(`/api/admin/users/${targetId}/delete`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(200);

    const tombstone = await prisma.accountDeletionRequest.findFirst({
      where: {
        userId: targetId,
        status: "completed",
        metadata: {
          path: ["deletedIdentityHash"],
          equals: hashDeletedIdentity(targetEmail),
        },
      },
    });
    expect(tombstone?.completedAt).toBeTruthy();

    await request(app)
      .get("/me")
      .set("Authorization", `Bearer ${staleTargetToken}`)
      .expect(401);
    await expect(prisma.user.findUnique({ where: { email: targetEmail } })).resolves.toBeNull();
  });
});
