import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

describeDb("report submission creates moderation cases", () => {
  const app = createApp();
  const reporterId = "50000000-0000-0000-0000-000000000001";
  const subjectId = "50000000-0000-0000-0000-000000000002";
  const token = jwt.sign({ sub: reporterId, email: "reporter@example.com" }, JWT_SECRET);

  beforeAll(async () => {
    await ensureDatabaseReady();

    await prisma.adminAudit.deleteMany({
      where: {
        actor: reporterId,
      },
    });
    await prisma.moderationCaseEvent.deleteMany({
      where: {
        actorId: reporterId,
      },
    });
    await prisma.moderationCase.deleteMany({
      where: {
        reporterUserId: reporterId,
      },
    });
    await prisma.report.deleteMany({
      where: {
        reporter: reporterId,
      },
    });
    await prisma.user.deleteMany({
      where: {
        id: { in: [reporterId, subjectId] },
      },
    });

    await prisma.user.createMany({
      data: [
        {
          id: reporterId,
          email: "reporter@example.com",
          verified: true,
          verifiedAt: new Date(),
          phoneVerified: true,
          phoneVerifiedAt: new Date(),
          selfieStatus: "approved",
          launchMode: "IN_PILOT",
          launchCheckedAt: new Date(),
          intakeComplete: true,
          planStatus: "active_paid",
        },
        {
          id: subjectId,
          email: "subject@example.com",
          verified: true,
          verifiedAt: new Date(),
          phoneVerified: true,
          phoneVerifiedAt: new Date(),
          selfieStatus: "approved",
          launchMode: "IN_PILOT",
          launchCheckedAt: new Date(),
          intakeComplete: true,
          planStatus: "active_paid",
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.adminAudit.deleteMany({
      where: {
        actor: reporterId,
      },
    });
    await prisma.moderationCaseEvent.deleteMany({
      where: {
        actorId: reporterId,
      },
    });
    await prisma.moderationCase.deleteMany({
      where: {
        reporterUserId: reporterId,
      },
    });
    await prisma.report.deleteMany({
      where: {
        reporter: reporterId,
      },
    });
    await prisma.user.deleteMany({
      where: {
        id: { in: [reporterId, subjectId] },
      },
    });
  });

  it("returns a report reference and creates a linked moderation case with audit history", async () => {
    const response = await request(app)
      .post("/v1/reports")
      .set("Authorization", `Bearer ${token}`)
      .send({
        targetType: "profile",
        targetId: subjectId,
        reason: "Unsafe behavior",
        details: "Would like this reviewed.",
      })
      .expect(201);

    expect(response.body).toMatchObject({
      ok: true,
      severity: "HIGH",
      message: "Thanks. We logged your report and our team can review it.",
    });
    expect(response.body.reportId).toEqual(expect.any(String));
    expect(response.body.caseId).toEqual(expect.any(String));
    expect(response.body.reference).toMatch(/^RPT-[A-F0-9]{8}$/);

    const moderationCase = await prisma.moderationCase.findUnique({
      where: { id: response.body.caseId },
      include: {
        report: true,
        events: true,
      },
    });

    expect(moderationCase).not.toBeNull();
    expect(moderationCase?.reportId).toBe(response.body.reportId);
    expect(moderationCase?.severity).toBe("HIGH");
    expect(moderationCase?.status).toBe("NEW");
    expect(moderationCase?.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "CREATED",
          actorId: reporterId,
        }),
      ]),
    );

    const audit = await prisma.adminAudit.findFirst({
      where: {
        actor: reporterId,
        entityId: response.body.caseId,
        action: "moderation.case.create_from_report",
      },
      orderBy: { createdAt: "desc" },
    });

    expect(audit).not.toBeNull();
    expect(audit?.notes).toBe("Unsafe behavior");
  });
});
