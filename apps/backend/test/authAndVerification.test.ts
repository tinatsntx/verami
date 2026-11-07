import request from "supertest";
import jwt from "jsonwebtoken";
import { intakeWizardDraftSchema } from "@duet/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../src/app";
import { prisma } from "../src/db/prisma";
import * as otpService from "../src/services/otpService";
import { verificationProvider } from "../src/verify";

const app = createApp();
const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;
const tokenFor = (userId: string) => jwt.sign({ sub: userId }, JWT_SECRET);

const requestOtpForEmailMock = vi.spyOn(otpService, "requestOtpForEmail");
const verifyOtpForEmailMock = vi.spyOn(otpService, "verifyOtpForEmail");
const hashIdentifierMock = vi.spyOn(otpService, "hashIdentifier").mockImplementation((value: string) => `hash:${value}`);

const userUpdateMock = vi.spyOn(prisma.user, "update");
const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
const verificationFindFirstMock = vi.spyOn(prisma.verificationStatus, "findFirst");
const verificationUpsertMock = vi.spyOn(prisma.verificationStatus, "upsert");
const startCheckMock = vi.spyOn(verificationProvider, "startCheck");

describe("auth routes", () => {
  beforeEach(() => {
    requestOtpForEmailMock.mockReset();
    verifyOtpForEmailMock.mockReset();
    hashIdentifierMock.mockClear();
    userUpdateMock.mockReset();
    userFindUniqueMock.mockReset();
  });

  it("returns debug OTP code only when OTP_TEST_MODE is true", async () => {
    process.env.OTP_TEST_MODE = "true";
    const expiresAt = new Date("2025-01-01T00:00:00Z");
    requestOtpForEmailMock.mockResolvedValue({ code: "123456", expiresAt });

    const res = await request(app).post("/v1/auth/request-otp").send({ email: "user@example.com" }).expect(200);

    expect(res.body).toMatchObject({ ok: true, debugCode: "123456" });
    expect(new Date(res.body.expiresAt).toISOString()).toBe(expiresAt.toISOString());
    process.env.OTP_TEST_MODE = "false";
  });

  it("verifies OTP and returns user id", async () => {
    verifyOtpForEmailMock.mockResolvedValue({ id: "user-123" } as any);

    const res = await request(app)
      .post("/v1/auth/verify-otp")
      .send({ email: "user@example.com", code: "654321" })
      .expect(200);

    expect(res.body).toEqual({ ok: true, userId: "user-123", consentToken: expect.any(String) });
  });

  it("captures consent for matchmaking and verification", async () => {
    userFindUniqueMock.mockResolvedValue({ id: "user-1", email: "user@example.com" } as any);
    userUpdateMock.mockResolvedValue({
      id: "user-1",
      profile: {
        consentMatchmaking: true,
        consentVerification: true,
      },
    } as any);

    const res = await request(app)
      .post("/v1/auth/consent")
      .set("Authorization", `Bearer ${tokenFor("user-1")}`)
      .send({
        email: "user@example.com",
        consentMatchmaking: true,
        consentVerification: true,
      })
      .expect(200);

    expect(userUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "user-1" },
      }),
    );
    expect(res.body.ok).toBe(true);
    expect(res.body.userId).toBe("user-1");
  });
});

describe("verification routes", () => {
  beforeEach(() => {
    userFindUniqueMock.mockReset();
    verificationUpsertMock.mockReset();
    verificationFindFirstMock.mockReset();
    startCheckMock.mockReset();
  });

  it("requires auth before starting document verification", async () => {
    await request(app)
      .post("/v1/verification/document/start")
      .send({ email: "user@example.com", documentType: "passport" })
      .expect(401);
  });

  it("rejects verification start when consent missing", async () => {
    userFindUniqueMock.mockResolvedValue({
      id: "user-1",
      email: "user@example.com",
      profile: { consentVerification: false },
    } as any);

    const res = await request(app)
      .post("/v1/verification/document/start")
      .set("Authorization", `Bearer ${tokenFor("user-1")}`)
      .send({ email: "user@example.com", documentType: "passport" })
      .expect(403);

    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(res.body.error.details?.reason).toBe("verification_consent_required");
  });

  it("stores verification result when consented", async () => {
    userFindUniqueMock.mockResolvedValue({
      id: "user-1",
      email: "user@example.com",
      profile: { consentVerification: true },
    } as any);

    startCheckMock.mockResolvedValue({
      status: "approved",
      reference: "mock-ref",
      redactedUrl: "https://example.com/redacted",
    });

    const res = await request(app)
      .post("/v1/verification/document/start")
      .set("Authorization", `Bearer ${tokenFor("user-1")}`)
      .send({ email: "user@example.com", documentType: "passport" })
      .expect(200);

    expect(startCheckMock).toHaveBeenCalledWith(
      expect.objectContaining({ email: "user@example.com", documentType: "passport" }),
    );
    expect(verificationUpsertMock).toHaveBeenCalled();
    expect(res.body.result.status).toBe("approved");
  });

  it("rejects document verification requests for another email", async () => {
    userFindUniqueMock.mockResolvedValue({
      id: "user-1",
      email: "owner@example.com",
      profile: { consentVerification: true },
    } as any);

    const res = await request(app)
      .post("/v1/verification/document/start")
      .set("Authorization", `Bearer ${tokenFor("user-1")}`)
      .send({ email: "victim@example.com", documentType: "passport" })
      .expect(403);

    expect(res.body.error.details?.reason).toBe("verification_email_mismatch");
    expect(startCheckMock).not.toHaveBeenCalled();
  });

  it("returns null status when no record exists", async () => {
    userFindUniqueMock.mockResolvedValue({
      id: "user-1",
      email: "user@example.com",
      profile: { consentVerification: true },
    } as any);

    const res = await request(app)
      .get("/v1/verification/status")
      .set("Authorization", `Bearer ${tokenFor("user-1")}`)
      .query({ email: "user@example.com" })
      .expect(200);

    expect(res.body).toEqual({ ok: true, status: null });
  });
});

describe("concierge intake drafts", () => {
  beforeEach(() => {
    userFindUniqueMock.mockReset();
  });

  it("saves and retrieves draft payload", async () => {
    const email = `draft-${Date.now()}@example.com`;
    const userId = "00000000-0000-4000-8000-000000000004";
    userFindUniqueMock.mockResolvedValue({
      id: userId,
      email,
      planStatus: "active_paid",
      launchMode: "IN_PILOT",
      launchRiskFlags: [],
    } as any);
    const token = tokenFor(userId);
    const draft = intakeWizardDraftSchema.parse({
      account: { email, phone: "", otpConsent: true },
      basics: { displayName: "Taylor", birthdate: "", pronouns: "", relationshipIntent: "long_term" },
      location: {
        city: "Dallas",
        state: "TX",
        coordinates: undefined,
        willingToTravelKm: 25,
        availability: { timezone: "America/Chicago", typicalWeek: ["Weeknights"], budget: "$$" },
      },
      preferences: { ageMin: 28, ageMax: 38, values: ["Service"], interests: ["Cycling"] },
      dealbreakers: {
        mustNot: [],
        lifestyle: { smoking: "no", drinking: "sometimes", wantsKids: "open" },
        safety: ["First meet in public"],
      },
      media: { photos: [], selfieVerified: false },
      review: { consentToMatchmaking: true, consentToVerification: true, notesForMatchmaker: "" },
    });

    await request(app)
      .post("/v1/concierge/intake/draft")
      .set("Authorization", `Bearer ${token}`)
      .send({ email, draft })
      .expect(200);

    const res = await request(app)
      .get("/v1/concierge/intake/draft")
      .set("Authorization", `Bearer ${token}`)
      .query({ email })
      .expect(200);

    expect(res.body.ok).toBe(true);
    expect(res.body.draft).toEqual(draft);
    expect(typeof res.body.updatedAt === "string").toBe(true);
  });
});
