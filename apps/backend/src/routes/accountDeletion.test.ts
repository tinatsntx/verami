import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { describeDb } from "../testUtils/describeDb";
import { ensureDatabaseReady } from "../testUtils/ensureDatabaseReady";

describeDb("account deletion routes", () => {
  process.env.JWT_SECRET = "test-jwt-secret";
  process.env.ACCOUNT_DELETION_GRACE_DAYS = "30";

  const app = createApp();
  const userId = "00000000-0000-0000-0000-00000000ad01";
  const email = "account-deletion-route@example.com";
  const token = jwt.sign({ sub: userId, email }, process.env.JWT_SECRET!);

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.accountDataExportJob.deleteMany({ where: { userId } });
    await prisma.accountDeletionRequest.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });

    await prisma.user.create({
      data: {
        id: userId,
        email,
        verified: true,
        verifiedAt: new Date(),
        planStatus: "active_paid",
        membershipActiveUntil: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
        phoneVerified: true,
        phoneVerifiedAt: new Date(),
        selfieStatus: "approved",
        launchMode: "IN_PILOT",
      },
    });
  });

  afterAll(async () => {
    await prisma.accountDataExportJob.deleteMany({ where: { userId } });
    await prisma.accountDeletionRequest.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
  });

  it("returns none state before request", async () => {
    const response = await request(app)
      .get("/v1/account/deletion-requests/current")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(response.body.data?.status).toBe("none");
    expect(response.body.data?.phase).toBe("none");
  });

  it("requires DELETE confirm text when issuing deletion reauth proof", async () => {
    await request(app)
      .post("/v1/account/deletion-requests/reauth")
      .set("Authorization", `Bearer ${token}`)
      .send({ intent: "deletion", confirmText: "nope" })
      .expect(400);
  });

  it("schedules deletion at or beyond membership access end and supports cancellation", async () => {
    const proofResponse = await request(app)
      .post("/v1/account/deletion-requests/reauth")
      .set("Authorization", `Bearer ${token}`)
      .send({ intent: "deletion", confirmText: "DELETE" })
      .expect(200);

    const proof = proofResponse.body.data as { timestamp: number; signature: string };
    const requestResponse = await request(app)
      .post("/v1/account/deletion-requests")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Session-Reauth", String(proof.timestamp))
      .set("X-Session-Reauth-Signature", proof.signature)
      .send({ reason: "testing account deletion schedule" })
      .expect(202);

    expect(requestResponse.body.data?.status).toBe("pending");
    expect(requestResponse.body.data?.phase).toBe("scheduled");
    expect(typeof requestResponse.body.data?.executableAt).toBe("string");

    const executableAt = new Date(requestResponse.body.data.executableAt).getTime();
    const now = Date.now();
    const minimumGrace = now + 29 * 24 * 60 * 60 * 1000;
    expect(executableAt).toBeGreaterThan(minimumGrace);

    const cancelProofResponse = await request(app)
      .post("/v1/account/deletion-requests/reauth")
      .set("Authorization", `Bearer ${token}`)
      .send({ intent: "deletion", confirmText: "DELETE" })
      .expect(200);
    const cancelProof = cancelProofResponse.body.data as { timestamp: number; signature: string };

    const cancelResponse = await request(app)
      .post("/v1/account/deletion-requests/cancel")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Session-Reauth", String(cancelProof.timestamp))
      .set("X-Session-Reauth-Signature", cancelProof.signature)
      .send({})
      .expect(200);

    expect(cancelResponse.body.data?.status).toBe("cancelled");
  });

  it("creates export jobs and allows download", async () => {
    await prisma.user.update({
      where: { id: userId },
      data: {
        chemistryConsentJson: {
          enabled: true,
          version: "v2",
          capturedAt: "2026-03-05T12:00:00.000Z",
          bodyConsentAt: null,
          modules: {
            visualAttraction: true,
            styleTrendFit: true,
            premiumPolishCues: true,
            bodyPresentation: false,
          },
          selectedPhotoIds: ["chem_profile_1"],
        },
        chemistryInsightsJson: {
          version: "v2",
          provider: "stub_visual_profile_v1",
          generatedAt: "2026-03-05T12:00:00.000Z",
          selectedPhotoIds: ["chem_profile_1"],
          confidence: 0.82,
          authenticity: { suspectedHeavyFiltering: false },
          visualAttraction: {
            warmth: 71,
            grooming: 74,
            expressiveness: 69,
            cameraPresence: 76,
            notes: ["clear_capture"],
          },
          exclusions: [
            "no_sensitive_traits",
            "no_ethnicity_inference",
            "no_exact_price_estimation",
            "no_public_hotness_score",
          ],
        },
      },
    });

    const proofResponse = await request(app)
      .post("/v1/account/deletion-requests/reauth")
      .set("Authorization", `Bearer ${token}`)
      .send({ intent: "export" })
      .expect(200);
    const proof = proofResponse.body.data as { timestamp: number; signature: string };

    const createExportResponse = await request(app)
      .post("/v1/account/deletion-export")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Session-Reauth", String(proof.timestamp))
      .set("X-Session-Reauth-Signature", proof.signature)
      .send({})
      .expect(201);

    expect(createExportResponse.body.data?.status).toBe("ready");
    expect(typeof createExportResponse.body.data?.downloadToken).toBe("string");

    const statusResponse = await request(app)
      .get("/v1/account/deletion-export")
      .set("Authorization", `Bearer ${token}`)
      .expect(200);
    expect(statusResponse.body.data?.status).toBe("ready");

    const tokenValue = createExportResponse.body.data.downloadToken as string;
    const downloadResponse = await request(app)
      .get(`/v1/account/deletion-export/download/${encodeURIComponent(tokenValue)}`)
      .set("Authorization", `Bearer ${token}`)
      .expect(200);

    expect(downloadResponse.text).toContain("\"generatedAt\"");
    expect(downloadResponse.text).toContain(email);
    expect(downloadResponse.text).toContain("\"chemistryConsentV2\"");
    expect(downloadResponse.text).toContain("\"chemistryInsightsV2\"");
    expect(downloadResponse.headers["cache-control"]).toBe("no-store");

    const foreignId = "00000000-0000-0000-0000-00000000ad02";
    const foreignEmail = "synthetic-export-other@example.test";
    await prisma.user.create({ data: { id: foreignId, email: foreignEmail, verified: true } });
    try {
      const foreignToken = jwt.sign({ sub: foreignId, email: foreignEmail }, process.env.JWT_SECRET!);
      await request(app)
        .get(`/v1/account/deletion-export/download/${encodeURIComponent(tokenValue)}`)
        .set("Authorization", `Bearer ${foreignToken}`)
        .expect(404);
      const repeated = await request(app)
        .get(`/v1/account/deletion-export/download/${encodeURIComponent(tokenValue)}`)
        .set("Authorization", `Bearer ${token}`)
        .expect(200);
      expect(repeated.text).toBe(downloadResponse.text);
    } finally {
      await prisma.user.delete({ where: { id: foreignId } });
    }
  });
});
