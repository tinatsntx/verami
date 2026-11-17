import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { processDueAccountDeletionRequests, requestDataExport } from "../services/accountDeletionService";
import { exactEmailInsensitive } from "../lib/emailMatch";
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
      .send({ intent: "cancel_deletion" })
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

  it("hard-deletes a member together with their email- and id-keyed rows that have no foreign key", async () => {
    const memberId = "00000000-0000-0000-0000-00000000ad11";
    const memberEmail = "synthetic-unlinked-purge-ad11@example.test";
    const partnerId = "00000000-0000-0000-0000-00000000ad12";
    const cleanup = async () => {
      await prisma.conciergeSnapshot.deleteMany({ where: { email: exactEmailInsensitive(memberEmail) } });
      await prisma.matchFeedback.deleteMany({ where: { email: exactEmailInsensitive(memberEmail) } });
      await prisma.otpToken.deleteMany({ where: { email: exactEmailInsensitive(memberEmail) } });
      await prisma.rcfaCompatibilityCache.deleteMany({ where: { OR: [{ userAId: memberId }, { userBId: memberId }] } });
      await prisma.conciergeAction.deleteMany({ where: { targetId: memberId } });
      await prisma.accountDeletionRequest.deleteMany({ where: { userId: memberId } });
      await prisma.user.deleteMany({ where: { id: memberId } });
    };
    await cleanup();
    try {
      await prisma.user.create({ data: { id: memberId, email: memberEmail, verified: true } });
      // Differently-cased copies must not survive the purge.
      await prisma.conciergeSnapshot.create({ data: { email: memberEmail.toUpperCase(), name: "Synthetic" } });
      await prisma.matchFeedback.create({
        data: { email: memberEmail, matchId: "00000000-0000-0000-0000-00000000ad13", action: "more_like_this" },
      });
      await prisma.otpToken.create({
        data: { email: memberEmail, codeHash: "synthetic-hash", expiresAt: new Date(Date.now() + 60_000) },
      });
      await prisma.rcfaCompatibilityCache.create({
        data: { userAId: partnerId, userBId: memberId, version: "synthetic-v1", vector: {}, foundational: {} },
      });
      const request = await prisma.accountDeletionRequest.create({
        data: {
          userId: memberId,
          status: "pending",
          force: true,
          requestedAt: new Date(Date.now() - 60_000),
          executableAt: new Date(Date.now() - 60_000),
          metadata: { deletedIdentityHash: "synthetic-identity-hash" },
        },
      });

      await processDueAccountDeletionRequests(50);

      expect(await prisma.user.findUnique({ where: { id: memberId } })).toBeNull();
      const insensitive = exactEmailInsensitive(memberEmail);
      expect(await prisma.conciergeSnapshot.count({ where: { email: insensitive } })).toBe(0);
      expect(await prisma.matchFeedback.count({ where: { email: insensitive } })).toBe(0);
      expect(await prisma.otpToken.count({ where: { email: insensitive } })).toBe(0);
      expect(
        await prisma.rcfaCompatibilityCache.count({ where: { OR: [{ userAId: memberId }, { userBId: memberId }] } }),
      ).toBe(0);
      const completed = await prisma.accountDeletionRequest.findUnique({ where: { id: request.id } });
      expect(completed?.status).toBe("completed");
      expect((completed?.metadata as any)?.accountDeletion?.unlinkedDataPurge).toMatchObject({
        conciergeSnapshots: 1,
        matchFeedback: 1,
        otpTokens: 1,
        rcfaCompatibilityCache: 1,
      });
    } finally {
      await cleanup();
    }
  });

  it("exports the member's phone verification, sent messages and concierge conversation but not the partner's messages", async () => {
    const memberId = "00000000-0000-0000-0000-00000000ad21";
    const memberEmail = "synthetic-export-member-ad21@example.test";
    const partnerId = "00000000-0000-0000-0000-00000000ad22";
    const partnerEmail = "synthetic-export-partner-ad22@example.test";
    const partnerMessage = "synthetic partner message ad22";
    const cleanup = async () => {
      await prisma.match.deleteMany({ where: { OR: [{ a: memberId }, { b: memberId }] } });
      await prisma.accountDataExportJob.deleteMany({ where: { userId: memberId } });
      await prisma.user.deleteMany({ where: { id: { in: [memberId, partnerId] } } });
    };
    await cleanup();
    try {
      await prisma.user.create({ data: { id: memberId, email: memberEmail, verified: true } });
      await prisma.user.create({ data: { id: partnerId, email: partnerEmail, verified: true } });
      await prisma.phoneVerification.create({
        data: { userId: memberId, phone: "+15550002121", status: "approved", lineType: "mobile", verifiedAt: new Date() },
      });
      const match = await prisma.match.create({ data: { a: partnerId, b: memberId, status: "chat_open" } });
      await prisma.matchMessage.create({ data: { matchId: match.id, senderId: memberId, body: "synthetic member message ad21" } });
      await prisma.matchMessage.create({ data: { matchId: match.id, senderId: partnerId, body: partnerMessage } });
      await prisma.conversationThread.create({
        data: {
          userId: memberId,
          kind: "synthetic-export-ad21",
          messages: { create: [{ role: "user", text: "synthetic concierge question ad21" }] },
        },
      });

      const summary = await requestDataExport(memberId);
      const job = await prisma.accountDataExportJob.findUnique({ where: { id: summary.jobId } });
      const payload = job?.payload as any;
      const serialized = JSON.stringify(payload);

      expect(payload.verification.phoneVerification).toMatchObject({ phone: "+15550002121", status: "approved" });
      expect(payload.messagesSent).toEqual([
        expect.objectContaining({ matchId: match.id, body: "synthetic member message ad21" }),
      ]);
      expect(payload.matches).toEqual([expect.objectContaining({ id: match.id, status: "chat_open" })]);
      expect(payload.conciergeConversations).toEqual([
        expect.objectContaining({
          kind: "synthetic-export-ad21",
          messages: [expect.objectContaining({ role: "user", text: "synthetic concierge question ad21" })],
        }),
      ]);
      expect(serialized).not.toContain(partnerMessage);
      expect(serialized).not.toContain(partnerId);
      expect(serialized).not.toContain(partnerEmail);
    } finally {
      await cleanup();
    }
  });

  it("matches an underscore email exactly: purges and exports the member's rows, never a look-alike address's", async () => {
    const memberId = "00000000-0000-0000-0000-00000000ad31";
    const memberEmail = "synthetic_wild-ad31@example.test";
    // Differs only where the member has `_`, which an unescaped ILIKE treats as a wildcard.
    const lookAlikeEmail = "syntheticXwild-ad31@example.test";
    const lookAlikeName = "synthetic look-alike name ad31";
    const lookAlikePhone = "+15550003131";
    const emails = [memberEmail, lookAlikeEmail];
    const cleanup = async () => {
      // Exact emails only: no insensitive matching in setup/cleanup.
      await prisma.conciergeSnapshot.deleteMany({ where: { email: { in: emails } } });
      await prisma.matchFeedback.deleteMany({ where: { email: { in: emails } } });
      await prisma.otpToken.deleteMany({ where: { email: { in: emails } } });
      await prisma.waitlistEntry.deleteMany({ where: { email: { in: emails } } });
      await prisma.accountDataExportJob.deleteMany({ where: { userId: memberId } });
      await prisma.accountDeletionRequest.deleteMany({ where: { userId: memberId } });
      await prisma.user.deleteMany({ where: { id: memberId } });
    };
    const seedEmailRows = async (email: string, name: string, phone: string) => {
      await prisma.conciergeSnapshot.create({ data: { email, name, intakeSummary: `${name} summary` } });
      await prisma.matchFeedback.create({
        data: { email, matchId: "00000000-0000-0000-0000-00000000ad33", action: "more_like_this" },
      });
      await prisma.otpToken.create({ data: { email, codeHash: "synthetic-hash", expiresAt: new Date(Date.now() + 60_000) } });
      await prisma.waitlistEntry.create({ data: { email, phone, source: "synthetic-ad31" } });
    };
    await cleanup();
    try {
      await prisma.user.create({ data: { id: memberId, email: memberEmail, verified: true } });
      await seedEmailRows(memberEmail, "synthetic member ad31", "+15550003130");
      await seedEmailRows(lookAlikeEmail, lookAlikeName, lookAlikePhone);

      const summary = await requestDataExport(memberId);
      const job = await prisma.accountDataExportJob.findUnique({ where: { id: summary.jobId } });
      const payload = job?.payload as any;
      const serialized = JSON.stringify(payload);
      expect(payload.conciergeSnapshots).toEqual([expect.objectContaining({ name: "synthetic member ad31" })]);
      expect(payload.waitlist).toEqual([expect.objectContaining({ email: memberEmail, phone: "+15550003130" })]);
      expect(payload.matchFeedback).toHaveLength(1);
      expect(serialized).not.toContain(lookAlikeEmail);
      expect(serialized).not.toContain(lookAlikeName);
      expect(serialized).not.toContain(lookAlikePhone);

      await prisma.accountDeletionRequest.create({
        data: {
          userId: memberId,
          status: "pending",
          force: true,
          requestedAt: new Date(Date.now() - 60_000),
          executableAt: new Date(Date.now() - 60_000),
          metadata: { deletedIdentityHash: "synthetic-identity-hash-ad31" },
        },
      });
      await processDueAccountDeletionRequests(50);

      expect(await prisma.user.findUnique({ where: { id: memberId } })).toBeNull();
      for (const [email, expected] of [
        [memberEmail, 0],
        [lookAlikeEmail, 1],
      ] as const) {
        expect(await prisma.conciergeSnapshot.count({ where: { email } }), `snapshot ${email}`).toBe(expected);
        expect(await prisma.matchFeedback.count({ where: { email } }), `match feedback ${email}`).toBe(expected);
        expect(await prisma.otpToken.count({ where: { email } }), `otp ${email}`).toBe(expected);
        expect(await prisma.waitlistEntry.count({ where: { email } }), `waitlist ${email}`).toBe(expected);
      }
    } finally {
      await cleanup();
    }
  });
});
