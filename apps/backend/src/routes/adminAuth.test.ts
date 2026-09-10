import request from "supertest";
import jwt from "jsonwebtoken";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;

const adminUserId = "10000000-0000-0000-0000-000000000099";
const adminToken = jwt.sign({ sub: adminUserId, roles: ["admin"] }, JWT_SECRET);
const userToken = jwt.sign({ sub: "regular-user", roles: ["member"] }, JWT_SECRET);
const adminRoutePrefixes = ["/api/admin", "/admin"] as const;
const realUserFindUnique = prisma.user.findUnique.bind(prisma.user);

describe("admin route security headers and authorization", () => {
  const app = createApp();

  beforeEach(() => {
    vi.spyOn(prisma.user, "findUnique").mockImplementation((async (args: any) => ({
      id: args.where.id,
    })) as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(prisma.user, "findUnique", {
      configurable: true,
      writable: true,
      value: realUserFindUnique,
    });
  });

  it.each(adminRoutePrefixes)("returns 401 with no-store for unauthenticated %s requests", async (prefix) => {
    const response = await request(app).get(`${prefix}/security-probe-not-found`).expect(401);

    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it.each(adminRoutePrefixes)("returns 403 with no-store for non-admin %s requests", async (prefix) => {
    const response = await request(app)
      .get(`${prefix}/security-probe-not-found`)
      .set("Authorization", `Bearer ${userToken}`)
      .expect(403);

    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it.each(adminRoutePrefixes)("allows admin authorization through %s and keeps no-store", async (prefix) => {
    const response = await request(app)
      .get(`${prefix}/security-probe-not-found`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(404);

    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it.each(adminRoutePrefixes)("rejects another member's selfie without a direct URL fallback at %s", async (prefix) => {
    vi.mocked(prisma.user.findUnique).mockImplementation((async (args: any) => ({
      id: args.where.id,
      selfieUrl: "https://media.example.com/selfies/other-user/private.jpg",
    })) as any);
    vi.spyOn(prisma.selfieVerificationSession, "findFirst").mockResolvedValue(null);

    const response = await request(app)
      .get(`${prefix}/selfies/target-user`)
      .set("Authorization", `Bearer ${adminToken}`)
      .expect(400);

    expect(response.body).toEqual({ error: "selfie_needs_reupload" });
    expect(response.headers.location).toBeUndefined();
    expect(response.headers["cache-control"]).toBe("no-store");
  });
});

describeDb("admin auth and audit", () => {
  const app = createApp();
  const targetUserId = "10000000-0000-0000-0000-000000000001";
  const sensitiveUserValues = {
    email: "audit-sensitive-user@example.com",
    passwordHash: "PASSWORD_HASH_SHOULD_NOT_BE_AUDITED",
    phone: "+12145550191",
    phoneNumber: "+12145550192",
    selfieUrl: "s3://sensitive/SELFIE_URL_AUDIT_SENTINEL.jpg",
    faceEmbeddingJson: { vector: ["FACE_EMBEDDING_AUDIT_SENTINEL"] },
    chemistryEmbeddingJson: { vector: ["CHEMISTRY_EMBEDDING_AUDIT_SENTINEL"] },
  };
  const selfieAuditWhere = {
    entityId: targetUserId,
    action: { in: ["selfie.approve", "selfie.reject"] },
  };

  const expectNoSensitiveUserData = (audit: unknown) => {
    const serializedAudit = JSON.stringify(audit);
    for (const sensitiveKey of [
      "email",
      "passwordHash",
      "phone",
      "phoneNumber",
      "selfieUrl",
      "faceEmbeddingJson",
      "chemistryEmbeddingJson",
    ]) {
      expect(serializedAudit).not.toContain(`"${sensitiveKey}"`);
    }
    for (const sensitiveValue of [
      sensitiveUserValues.email,
      sensitiveUserValues.passwordHash,
      sensitiveUserValues.phone,
      sensitiveUserValues.phoneNumber,
      sensitiveUserValues.selfieUrl,
      sensitiveUserValues.faceEmbeddingJson.vector[0],
      sensitiveUserValues.chemistryEmbeddingJson.vector[0],
    ]) {
      expect(serializedAudit).not.toContain(sensitiveValue);
    }
  };

  const resetSensitiveUser = async () => {
    await prisma.$executeRaw`
      INSERT INTO "users" (
        "id",
        "email",
        "password_hash",
        "phone",
        "phone_number",
        "phone_verified",
        "selfie_status",
        "selfie_review_reason",
        "selfie_last_checked_at",
        "selfie_url",
        "face_embedding_json",
        "chemistry_embedding_json",
        "plan_status",
        "intake_complete"
      ) VALUES (
        ${targetUserId}::uuid,
        ${sensitiveUserValues.email},
        ${sensitiveUserValues.passwordHash},
        ${sensitiveUserValues.phone},
        ${sensitiveUserValues.phoneNumber},
        true,
        'pending',
        'queued_for_manual_review',
        NULL,
        ${sensitiveUserValues.selfieUrl},
        ${JSON.stringify(sensitiveUserValues.faceEmbeddingJson)}::jsonb,
        ${JSON.stringify(sensitiveUserValues.chemistryEmbeddingJson)}::jsonb,
        'active_paid',
        false
      )
      ON CONFLICT ("id") DO UPDATE SET
        "email" = EXCLUDED."email",
        "password_hash" = EXCLUDED."password_hash",
        "phone" = EXCLUDED."phone",
        "phone_number" = EXCLUDED."phone_number",
        "phone_verified" = EXCLUDED."phone_verified",
        "selfie_status" = EXCLUDED."selfie_status",
        "selfie_review_reason" = EXCLUDED."selfie_review_reason",
        "selfie_last_checked_at" = EXCLUDED."selfie_last_checked_at",
        "selfie_url" = EXCLUDED."selfie_url",
        "face_embedding_json" = EXCLUDED."face_embedding_json",
        "chemistry_embedding_json" = EXCLUDED."chemistry_embedding_json",
        "plan_status" = EXCLUDED."plan_status",
        "intake_complete" = EXCLUDED."intake_complete"
    `;
  };

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.user.upsert({
      where: { id: adminUserId },
      update: {},
      create: {
        id: adminUserId,
        email: "audit-admin@example.com",
      },
    });
    await resetSensitiveUser();
  });

  beforeEach(async () => {
    await prisma.adminAudit.deleteMany({ where: selfieAuditWhere });
    await resetSensitiveUser();
  });

  afterAll(async () => {
    await prisma.adminAudit.deleteMany({ where: selfieAuditWhere });
    await prisma.user.deleteMany({ where: { id: { in: [targetUserId, adminUserId] } } });
  });

  it("writes only the selfie status transition for approval", async () => {
    const res = await request(app)
      .post(`/api/admin/selfies/${targetUserId}/approve`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ notes: "manual approval confirmed" })
      .expect(200);
    expect(res.body.ok).toBe(true);
    expect(res.headers["cache-control"]).toBe("no-store");

    const audit = await prisma.adminAudit.findFirst({
      where: { entityId: targetUserId, action: "selfie.approve" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).toBeTruthy();
    expect(audit?.actor).toBe(adminUserId);
    expect(audit?.before).toEqual({ selfieStatus: "pending" });
    expect(audit?.after).toEqual({ selfieStatus: "approved" });
    expectNoSensitiveUserData(audit);
  });

  it("writes only the selfie status transition for rejection", async () => {
    const res = await request(app)
      .post(`/admin/selfies/${targetUserId}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "manual rejection confirmed" })
      .expect(200);
    expect(res.body.ok).toBe(true);
    expect(res.headers["cache-control"]).toBe("no-store");

    const audit = await prisma.adminAudit.findFirst({
      where: { entityId: targetUserId, action: "selfie.reject" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).toBeTruthy();
    expect(audit?.actor).toBe(adminUserId);
    expect(audit?.before).toEqual({ selfieStatus: "pending" });
    expect(audit?.after).toEqual({ selfieStatus: "rejected" });
    expectNoSensitiveUserData(audit);
  });
});

