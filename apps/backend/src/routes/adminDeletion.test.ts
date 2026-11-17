import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

// Nothing reaches PayPal. None of these members has a PayPal subscription, so the mocks are
// never called; the existing tombstone case is unaffected.
vi.mock("../services/paypalClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/paypalClient")>()),
  getPaypalSubscriptionStatus: vi.fn(),
  cancelPaypalSubscription: vi.fn(),
}));

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { fetchAccountDeletionState } from "../services/accountDeletionService";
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

  // Dependency order: children before matches, reports and requests before users.
  async function cleanupMembers(ids: string[], reportIds: string[] = []) {
    const matchIds = (
      await prisma.match.findMany({ where: { OR: [{ a: { in: ids } }, { b: { in: ids } }] }, select: { id: true } })
    ).map((match) => match.id);
    await prisma.matchMessage.deleteMany({ where: { OR: [{ matchId: { in: matchIds } }, { senderId: { in: ids } }] } });
    await prisma.dateStake.deleteMany({
      where: { OR: [{ matchId: { in: matchIds } }, { initiatorId: { in: ids } }, { counterpartId: { in: ids } }] },
    });
    await prisma.match.deleteMany({ where: { id: { in: matchIds } } });
    await prisma.report.deleteMany({
      where: { OR: [{ id: { in: reportIds } }, { reporter: { in: ids } }, { reported: { in: ids } }] },
    });
    await prisma.accountDeletionRequest.deleteMany({ where: { userId: { in: ids } } });
    await prisma.adminAudit.deleteMany({ where: { entityType: "user", entityId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }

  it("deletes through the member path: the match and both members' messages go, reports stay de-identified", async () => {
    const memberId = "4f000000-0000-4000-8000-000000000011";
    const partnerId = "4f000000-0000-4000-8000-000000000012";
    const memberEmail = "synthetic-admin-delete-member-11@example.test";
    const ids = [memberId, partnerId];
    const reportIds: string[] = [];
    await cleanupMembers(ids);
    try {
      await prisma.user.create({ data: { id: memberId, email: memberEmail, verified: true } });
      await prisma.user.create({
        data: { id: partnerId, email: "synthetic-admin-delete-partner-12@example.test", verified: true },
      });
      const match = await prisma.match.create({ data: { a: memberId, b: partnerId, status: "chat_open" } });
      await prisma.matchMessage.create({ data: { matchId: match.id, senderId: memberId, body: "synthetic 11" } });
      await prisma.matchMessage.create({ data: { matchId: match.id, senderId: partnerId, body: "synthetic 12" } });
      const about = await prisma.report.create({
        data: {
          reporter: partnerId,
          reported: memberId,
          reason: "synthetic",
          metadata: { targetType: "profile", targetId: memberId },
        },
      });
      const filed = await prisma.report.create({ data: { reporter: memberId, reported: partnerId, reason: "synthetic" } });
      reportIds.push(about.id, filed.id);

      const res = await request(app)
        .post(`/api/admin/users/${memberId}/delete`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ok: true });
      expect(await prisma.user.findUnique({ where: { id: memberId } })).toBeNull();
      expect(await prisma.user.findUnique({ where: { id: partnerId } })).not.toBeNull();
      expect(await prisma.match.count({ where: { id: match.id } })).toBe(0);
      expect(await prisma.matchMessage.count({ where: { matchId: match.id } })).toBe(0);
      const aboutAfter = await prisma.report.findUnique({ where: { id: about.id } });
      expect(aboutAfter).toMatchObject({ reporter: partnerId, reported: null });
      expect(aboutAfter?.metadata).toEqual({ targetType: "profile" });
      expect(await prisma.report.findUnique({ where: { id: filed.id } })).toMatchObject({
        reporter: null,
        reported: partnerId,
      });
      const requests = await prisma.accountDeletionRequest.findMany({ where: { userId: memberId } });
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({ status: "completed", reason: "admin_delete", force: true });
      expect(requests[0].metadata).toMatchObject({
        deletedIdentityHash: hashDeletedIdentity(memberEmail),
        source: "admin_delete",
      });
      const audit = await prisma.adminAudit.findFirst({ where: { action: "user.delete", entityId: memberId } });
      expect(audit).not.toBeNull();
      expect(JSON.stringify(audit)).not.toContain(memberEmail);
    } finally {
      await cleanupMembers(ids, reportIds);
    }
  });

  it("refuses to delete a member with an open date stake and leaves no pending or blocked request", async () => {
    const memberId = "4f000000-0000-4000-8000-000000000021";
    const partnerId = "4f000000-0000-4000-8000-000000000022";
    const ids = [memberId, partnerId];
    await cleanupMembers(ids);
    try {
      await prisma.user.create({
        data: { id: memberId, email: "synthetic-admin-delete-stake-21@example.test", verified: true },
      });
      await prisma.user.create({
        data: { id: partnerId, email: "synthetic-admin-delete-partner-22@example.test", verified: true },
      });
      const match = await prisma.match.create({ data: { a: memberId, b: partnerId, status: "chat_open" } });
      const stake = await prisma.dateStake.create({
        data: {
          matchId: match.id,
          initiatorId: partnerId,
          counterpartId: memberId,
          amountCents: 2000,
          status: "authorized",
          paypalOrderId: "SYNTHETICORDERADM21",
          paypalAuthorizationId: "SYNTHETICAUTHADM21",
          authorizedAt: new Date(Date.now() - 60 * 60 * 1000),
          initiatorOptIn: true,
          counterpartOptIn: true,
          graceWindowHours: 24,
        },
      });

      const res = await request(app)
        .post(`/api/admin/users/${memberId}/delete`)
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "account_deletion_open_stake" });
      expect(await prisma.user.findUnique({ where: { id: memberId } })).not.toBeNull();
      expect(await prisma.match.count({ where: { id: match.id } })).toBe(1);
      expect(await prisma.dateStake.count({ where: { id: stake.id } })).toBe(1);
      expect(
        await prisma.accountDeletionRequest.count({
          where: { userId: memberId, status: { in: ["pending", "in_progress", "blocked"] } },
        }),
      ).toBe(0);
      const refused = await prisma.accountDeletionRequest.findFirst({ where: { userId: memberId } });
      expect(refused).toMatchObject({ status: "cancelled", reason: "admin_delete" });
      expect(refused?.metadata).toMatchObject({ adminRefusal: { error: "open_stake" } });
      const audits = await prisma.adminAudit.findMany({ where: { entityType: "user", entityId: memberId } });
      expect(audits.map((audit) => audit.action)).toEqual(["user.delete_refused"]);
      // The member's own deletion state does not show the refused admin request.
      expect((await fetchAccountDeletionState(memberId)).status).toBe("none");
    } finally {
      await cleanupMembers(ids);
    }
  });
});
