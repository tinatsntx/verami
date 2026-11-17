import jwt from "jsonwebtoken";
import request from "supertest";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

// Only the subscription calls made during deletion are replaced; nothing reaches PayPal. The
// other cases create no PayPal subscription, so these mocks are never called for them.
vi.mock("../services/paypalClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../services/paypalClient")>()),
  getPaypalSubscriptionStatus: vi.fn(),
  cancelPaypalSubscription: vi.fn(),
}));

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import { processDueAccountDeletionRequests, requestDataExport } from "../services/accountDeletionService";
import { PaypalApiError, cancelPaypalSubscription, getPaypalSubscriptionStatus } from "../services/paypalClient";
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

  // Removes every row these synthetic members can own, in dependency order: under
  // `prisma db push` the date_stakes and RCFA foreign keys are RESTRICT.
  async function cleanupMembers(ids: string[], reportIds: string[] = []) {
    const matchIds = (
      await prisma.match.findMany({ where: { OR: [{ a: { in: ids } }, { b: { in: ids } }] }, select: { id: true } })
    ).map((match) => match.id);
    const dateIds = (
      await prisma.datePlan.findMany({ where: { matchId: { in: matchIds } }, select: { id: true } })
    ).map((date) => date.id);
    await prisma.datePlanResponse.deleteMany({ where: { OR: [{ planId: { in: dateIds } }, { userId: { in: ids } }] } });
    await prisma.feedback.deleteMany({ where: { OR: [{ dateId: { in: dateIds } }, { fromUser: { in: ids } }] } });
    await prisma.datePlan.deleteMany({ where: { id: { in: dateIds } } });
    await prisma.matchMessage.deleteMany({ where: { OR: [{ matchId: { in: matchIds } }, { senderId: { in: ids } }] } });
    await prisma.dateStake.deleteMany({
      where: { OR: [{ matchId: { in: matchIds } }, { initiatorId: { in: ids } }, { counterpartId: { in: ids } }] },
    });
    await prisma.match.deleteMany({ where: { id: { in: matchIds } } });
    await prisma.rcfaAssessmentResponse.deleteMany({ where: { session: { userId: { in: ids } } } });
    await prisma.rcfaAssessmentResult.deleteMany({ where: { userId: { in: ids } } });
    await prisma.rcfaAssessmentSession.deleteMany({ where: { userId: { in: ids } } });
    await prisma.report.deleteMany({
      where: { OR: [{ id: { in: reportIds } }, { reporter: { in: ids } }, { reported: { in: ids } }] },
    });
    await prisma.accountDeletionRequest.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }

  async function createDueDeletionRequest(memberId: string, identityHash: string) {
    return prisma.accountDeletionRequest.create({
      data: {
        userId: memberId,
        status: "pending",
        force: true,
        requestedAt: new Date(Date.now() - 60_000),
        executableAt: new Date(Date.now() - 60_000),
        metadata: { deletedIdentityHash: identityHash },
      },
    });
  }

  it("removes the member's match for both people, with messages, dates, feedback and RCFA rows, and keeps the partner", async () => {
    const memberId = "00000000-0000-0000-0000-00000000ad41";
    const partnerId = "00000000-0000-0000-0000-00000000ad42";
    const ids = [memberId, partnerId];
    await cleanupMembers(ids);
    try {
      await prisma.user.create({ data: { id: memberId, email: "synthetic-match-purge-ad41@example.test", verified: true } });
      await prisma.user.create({ data: { id: partnerId, email: "synthetic-match-partner-ad42@example.test", verified: true } });
      const match = await prisma.match.create({ data: { a: partnerId, b: memberId, status: "chat_open" } });
      await prisma.matchMessage.create({ data: { matchId: match.id, senderId: memberId, body: "synthetic ad41" } });
      await prisma.matchMessage.create({ data: { matchId: match.id, senderId: partnerId, body: "synthetic ad42" } });
      const date = await prisma.datePlan.create({ data: { matchId: match.id, activity: "synthetic walk" } });
      await prisma.datePlanResponse.create({ data: { planId: date.id, userId: partnerId, intent: "confirm_interest" } });
      await prisma.feedback.create({ data: { dateId: date.id, fromUser: partnerId, notes: "synthetic partner feedback" } });
      await prisma.feedback.create({ data: { fromUser: memberId, notes: "synthetic member feedback" } });
      const session = await prisma.rcfaAssessmentSession.create({
        data: { userId: memberId, form: "QUICK", status: "COMPLETED", seed: 41, totalItems: 1, responseCount: 1 },
      });
      await prisma.rcfaAssessmentResponse.create({
        data: { sessionId: session.id, itemId: "synthetic-item", responsePayload: { value: 3 } },
      });
      await prisma.rcfaAssessmentResult.create({
        data: {
          userId: memberId,
          sessionId: session.id,
          form: "QUICK",
          interpretability: "INTERPRETABLE",
          useStatus: "ELIGIBLE",
          dataQualityScore: 90,
          constructScores: {},
          validityReport: {},
        },
      });
      const request = await createDueDeletionRequest(memberId, "synthetic-identity-hash-ad41");

      await processDueAccountDeletionRequests(50);

      expect(await prisma.user.findUnique({ where: { id: memberId } })).toBeNull();
      expect(await prisma.user.findUnique({ where: { id: partnerId } })).not.toBeNull();
      expect(await prisma.match.count({ where: { id: match.id } })).toBe(0);
      expect(await prisma.matchMessage.count({ where: { matchId: match.id } })).toBe(0);
      expect(await prisma.matchMessage.count({ where: { senderId: partnerId } })).toBe(0);
      expect(await prisma.datePlan.count({ where: { id: date.id } })).toBe(0);
      expect(await prisma.datePlanResponse.count({ where: { planId: date.id } })).toBe(0);
      expect(await prisma.feedback.count({ where: { OR: [{ dateId: date.id }, { fromUser: { in: ids } }] } })).toBe(0);
      expect(await prisma.rcfaAssessmentSession.count({ where: { userId: memberId } })).toBe(0);
      expect(await prisma.rcfaAssessmentResponse.count({ where: { sessionId: session.id } })).toBe(0);
      expect(await prisma.rcfaAssessmentResult.count({ where: { userId: memberId } })).toBe(0);
      const completed = await prisma.accountDeletionRequest.findUnique({ where: { id: request.id } });
      expect(completed?.status).toBe("completed");
      expect((completed?.metadata as any)?.deletedIdentityHash).toBe("synthetic-identity-hash-ad41");
      expect((completed?.metadata as any)?.accountDeletion?.matchDataPurge).toMatchObject({
        matches: 1,
        matchMessages: 2,
        dates: 1,
        datePlanResponses: 1,
        feedback: 2,
        rcfaSessions: 1,
      });
    } finally {
      await cleanupMembers(ids);
    }
  });

  it("completes the deletion of a member whose date stake is settled and removes the stake row", async () => {
    const memberId = "00000000-0000-0000-0000-00000000ad51";
    const partnerId = "00000000-0000-0000-0000-00000000ad52";
    const ids = [memberId, partnerId];
    await cleanupMembers(ids);
    try {
      await prisma.user.create({ data: { id: memberId, email: "synthetic-settled-stake-ad51@example.test", verified: true } });
      await prisma.user.create({ data: { id: partnerId, email: "synthetic-settled-partner-ad52@example.test", verified: true } });
      const match = await prisma.match.create({ data: { a: memberId, b: partnerId, status: "chat_open" } });
      const stake = await prisma.dateStake.create({
        data: {
          matchId: match.id,
          initiatorId: memberId,
          counterpartId: partnerId,
          amountCents: 2000,
          status: "failed",
          ruleOutcome: "authorization_voided",
          paypalOrderId: "SYNTHETICORDERAD51",
          paypalAuthorizationId: "SYNTHETICAUTHAD51",
          authorizedAt: new Date(Date.now() - 60 * 60 * 1000),
          graceWindowHours: 24,
        },
      });
      const request = await createDueDeletionRequest(memberId, "synthetic-identity-hash-ad51");

      await processDueAccountDeletionRequests(50);

      expect(await prisma.user.findUnique({ where: { id: memberId } })).toBeNull();
      expect(await prisma.user.findUnique({ where: { id: partnerId } })).not.toBeNull();
      expect(await prisma.dateStake.count({ where: { id: stake.id } })).toBe(0);
      expect((await prisma.accountDeletionRequest.findUnique({ where: { id: request.id } }))?.status).toBe("completed");
    } finally {
      await cleanupMembers(ids);
    }
  });

  it("postpones the deletion of a member with an open date stake and deletes nothing", async () => {
    const memberId = "00000000-0000-0000-0000-00000000ad61";
    const partnerId = "00000000-0000-0000-0000-00000000ad62";
    const ids = [memberId, partnerId];
    await cleanupMembers(ids);
    try {
      await prisma.user.create({ data: { id: memberId, email: "synthetic-open-stake-ad61@example.test", verified: true } });
      await prisma.user.create({ data: { id: partnerId, email: "synthetic-open-partner-ad62@example.test", verified: true } });
      const match = await prisma.match.create({ data: { a: memberId, b: partnerId, status: "chat_open" } });
      await prisma.matchMessage.create({ data: { matchId: match.id, senderId: memberId, body: "synthetic ad61" } });
      const stake = await prisma.dateStake.create({
        data: {
          matchId: match.id,
          initiatorId: partnerId,
          counterpartId: memberId,
          amountCents: 2000,
          status: "authorized",
          paypalOrderId: "SYNTHETICORDERAD61",
          paypalAuthorizationId: "SYNTHETICAUTHAD61",
          authorizedAt: new Date(Date.now() - 60 * 60 * 1000),
          initiatorOptIn: true,
          counterpartOptIn: true,
          graceWindowHours: 24,
        },
      });
      const request = await createDueDeletionRequest(memberId, "synthetic-identity-hash-ad61");

      await processDueAccountDeletionRequests(50);

      expect(await prisma.user.findUnique({ where: { id: memberId } })).not.toBeNull();
      expect(await prisma.match.count({ where: { id: match.id } })).toBe(1);
      expect(await prisma.matchMessage.count({ where: { matchId: match.id } })).toBe(1);
      expect(await prisma.dateStake.count({ where: { id: stake.id } })).toBe(1);
      const pending = await prisma.accountDeletionRequest.findUnique({ where: { id: request.id } });
      expect(pending?.status).toBe("pending");
      expect(pending?.blockedAt).toBeNull();
      expect(pending!.executableAt.getTime()).toBeGreaterThan(Date.now());
      expect(pending?.metadata).toMatchObject({
        deletedIdentityHash: "synthetic-identity-hash-ad61",
        postponed: { reason: "open_stake", count: 1 },
      });
    } finally {
      await cleanupMembers(ids);
    }
  });

  it("keeps reports filed by and about the member with the member's identity removed", async () => {
    const memberId = "00000000-0000-0000-0000-00000000ad71";
    const partnerId = "00000000-0000-0000-0000-00000000ad72";
    const ids = [memberId, partnerId];
    const reportIds: string[] = [];
    await cleanupMembers(ids);
    try {
      await prisma.user.create({ data: { id: memberId, email: "synthetic-report-member-ad71@example.test", verified: true } });
      await prisma.user.create({ data: { id: partnerId, email: "synthetic-report-partner-ad72@example.test", verified: true } });
      const filed = await prisma.report.create({
        data: {
          reporter: memberId,
          reported: partnerId,
          reason: "synthetic filed reason",
          metadata: { targetType: "profile", targetId: partnerId },
        },
      });
      const about = await prisma.report.create({
        data: {
          reporter: partnerId,
          reported: memberId,
          reason: "synthetic about reason",
          metadata: { targetType: "profile", targetId: memberId, details: "synthetic details" },
        },
      });
      reportIds.push(filed.id, about.id);
      await createDueDeletionRequest(memberId, "synthetic-identity-hash-ad71");

      await processDueAccountDeletionRequests(50);

      expect(await prisma.user.findUnique({ where: { id: memberId } })).toBeNull();
      const filedAfter = await prisma.report.findUnique({ where: { id: filed.id } });
      const aboutAfter = await prisma.report.findUnique({ where: { id: about.id } });
      expect(filedAfter).toMatchObject({ reporter: null, reported: partnerId, reason: "synthetic filed reason" });
      expect(filedAfter?.metadata).toEqual({ targetType: "profile", targetId: partnerId });
      expect(aboutAfter).toMatchObject({ reporter: partnerId, reported: null, reason: "synthetic about reason" });
      expect(aboutAfter?.metadata).toEqual({ targetType: "profile", details: "synthetic details" });
    } finally {
      await cleanupMembers(ids, reportIds);
    }
  });

  async function createMemberWithActiveSubscription(memberId: string, subscriptionId: string, email: string) {
    await prisma.user.create({
      data: { id: memberId, email, verified: true, planStatus: "active_paid", paypalSubscriptionId: subscriptionId },
    });
    await prisma.paypalSubscription.create({
      data: { userId: memberId, subscriptionId, status: "ACTIVE", planId: "P-SYNTHETIC" },
    });
  }

  it("cancels the member's active PayPal subscription before deleting the account", async () => {
    const memberId = "00000000-0000-0000-0000-00000000ad81";
    const subscriptionId = "I-SYNTHETICAD81";
    const cleanup = async () => {
      await prisma.paypalSubscription.deleteMany({ where: { OR: [{ userId: memberId }, { subscriptionId }] } });
      await cleanupMembers([memberId]);
    };
    await cleanup();
    try {
      await createMemberWithActiveSubscription(memberId, subscriptionId, "synthetic-paypal-cancel-ad81@example.test");
      const request = await createDueDeletionRequest(memberId, "synthetic-identity-hash-ad81");
      vi.mocked(getPaypalSubscriptionStatus).mockResolvedValue("ACTIVE");
      vi.mocked(cancelPaypalSubscription).mockResolvedValue(undefined);

      await processDueAccountDeletionRequests(50);

      const calls = vi.mocked(cancelPaypalSubscription).mock.calls.filter(([id]) => id === subscriptionId);
      expect(calls).toEqual([[subscriptionId, "Account deleted at the member's request"]]);
      expect(await prisma.user.findUnique({ where: { id: memberId } })).toBeNull();
      expect(await prisma.paypalSubscription.count({ where: { subscriptionId } })).toBe(0);
      const completed = await prisma.accountDeletionRequest.findUnique({ where: { id: request.id } });
      expect(completed?.status).toBe("completed");
      expect((completed?.metadata as any)?.accountDeletion?.subscriptionCancel).toEqual({
        cancelled: 1,
        alreadyInactive: 0,
        notBillable: 0,
        failed: 0,
      });
    } finally {
      vi.mocked(getPaypalSubscriptionStatus).mockReset();
      vi.mocked(cancelPaypalSubscription).mockReset();
      await cleanup();
    }
  });

  it("keeps the account and the pending request when the PayPal cancel fails", async () => {
    const memberId = "00000000-0000-0000-0000-00000000ad91";
    const subscriptionId = "I-SYNTHETICAD91";
    const cleanup = async () => {
      await prisma.paypalSubscription.deleteMany({ where: { OR: [{ userId: memberId }, { subscriptionId }] } });
      await cleanupMembers([memberId]);
    };
    await cleanup();
    try {
      await createMemberWithActiveSubscription(memberId, subscriptionId, "synthetic-paypal-fail-ad91@example.test");
      const request = await createDueDeletionRequest(memberId, "synthetic-identity-hash-ad91");
      vi.mocked(getPaypalSubscriptionStatus).mockResolvedValue("ACTIVE");
      vi.mocked(cancelPaypalSubscription).mockRejectedValue(new PaypalApiError(503));
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

      await processDueAccountDeletionRequests(50);
      log.mockRestore();

      expect(await prisma.user.findUnique({ where: { id: memberId } })).not.toBeNull();
      expect(await prisma.paypalSubscription.count({ where: { subscriptionId } })).toBe(1);
      const pending = await prisma.accountDeletionRequest.findUnique({ where: { id: request.id } });
      expect(pending?.status).toBe("pending");
      expect(pending?.blockedAt).toBeNull();
      expect(pending!.executableAt.getTime()).toBeGreaterThan(Date.now());
      expect(pending?.metadata).toMatchObject({
        deletedIdentityHash: "synthetic-identity-hash-ad91",
        postponed: { reason: "subscription_cancel_failed", attempts: 1 },
      });
    } finally {
      vi.mocked(getPaypalSubscriptionStatus).mockReset();
      vi.mocked(cancelPaypalSubscription).mockReset();
      await cleanup();
    }
  });
});
