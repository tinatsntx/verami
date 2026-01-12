import request from "supertest";
import jwt from "jsonwebtoken";
import { intakeWizardDraftSchema } from "@duet/shared";
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../src/ai/openai", () => ({
  conciergeChat: vi.fn().mockResolvedValue("hello"),
  extractSnapshotFromTranscript: vi.fn().mockResolvedValue({}),
}));

vi.mock("../src/services/otpService", () => ({
  requestOtpForEmail: vi.fn(),
  verifyOtpForEmail: vi.fn(),
  hashIdentifier: vi.fn((value: string) => `hash:${value}`),
}));

vi.mock("../src/db/prisma", () => {
  const mock = {
    otpToken: {
      create: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    user: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
    },
    verificationStatus: {
      findFirst: vi.fn(),
      upsert: vi.fn(),
    },
  };
  return { prisma: mock };
});

vi.mock("../src/verify", () => ({
  verificationProvider: {
    startCheck: vi.fn(),
  },
}));

import { requestOtpForEmail, verifyOtpForEmail } from "../src/services/otpService";
import { prisma } from "../src/db/prisma";
import { verificationProvider } from "../src/verify";
import { createApp } from "../src/app";

const app = createApp();
const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;
const tokenFor = (userId: string) => jwt.sign({ sub: userId }, JWT_SECRET);

describe("auth routes", () => {
  beforeEach(() => {
    vi.mocked(requestOtpForEmail).mockReset();
    vi.mocked(verifyOtpForEmail).mockReset();
    prisma.user.upsert.mockReset();
    prisma.user.findUnique?.mockReset();
  });

  it("returns debug OTP code only when OTP_TEST_MODE is true", async () => {
    process.env.OTP_TEST_MODE = "true";
    const expiresAt = new Date("2025-01-01T00:00:00Z");
    vi.mocked(requestOtpForEmail).mockResolvedValue({ code: "123456", expiresAt });

    const res = await request(app)
      .post("/v1/auth/request-otp")
      .send({ email: "user@example.com" })
      .expect(200);

    expect(res.body).toMatchObject({ ok: true, debugCode: "123456" });
    expect(new Date(res.body.expiresAt).toISOString()).toBe(expiresAt.toISOString());
    process.env.OTP_TEST_MODE = "false";
  });

  it("verifies OTP and returns user id", async () => {
    vi.mocked(verifyOtpForEmail).mockResolvedValue({ id: "user-123" } as any);

    const res = await request(app)
      .post("/v1/auth/verify-otp")
      .send({ email: "user@example.com", code: "654321" })
      .expect(200);

    expect(res.body).toEqual({ ok: true, userId: "user-123" });
  });

  it("captures consent for matchmaking and verification", async () => {
    prisma.user.upsert.mockResolvedValue({
      id: "user-1",
      profile: {
        consentMatchmaking: true,
        consentVerification: true,
      },
    } as any);

    const res = await request(app)
      .post("/v1/auth/consent")
      .send({
        email: "user@example.com",
        consentMatchmaking: true,
        consentVerification: true,
      })
      .expect(200);

    expect(prisma.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: "user@example.com" },
      }),
    );
    expect(res.body.ok).toBe(true);
    expect(res.body.userId).toBe("user-1");
  });
});

describe("verification routes", () => {
  beforeEach(() => {
    prisma.user.findUnique?.mockReset();
    prisma.verificationStatus.upsert.mockReset();
    prisma.verificationStatus.findFirst.mockReset();
    vi.mocked(verificationProvider.startCheck).mockReset();
  });

  it("rejects verification start when consent missing", async () => {
    prisma.user.findUnique?.mockResolvedValue({
      id: "user-1",
      profile: { consentVerification: false },
    } as any);

    const res = await request(app)
      .post("/v1/verification/document/start")
      .send({ email: "user@example.com", documentType: "passport" })
      .expect(403);

    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(res.body.error.details?.reason).toBe("verification_consent_required");
  });

  it("stores verification result when consented", async () => {
    prisma.user.findUnique?.mockResolvedValue({
      id: "user-1",
      profile: { consentVerification: true },
    } as any);

    vi.mocked(verificationProvider.startCheck).mockResolvedValue({
      status: "approved",
      reference: "mock-ref",
      redactedUrl: "https://example.com/redacted",
    });

    const res = await request(app)
      .post("/v1/verification/document/start")
      .send({ email: "user@example.com", documentType: "passport" })
      .expect(200);

    expect(verificationProvider.startCheck).toHaveBeenCalledWith(
      expect.objectContaining({ email: "user@example.com", documentType: "passport" }),
    );
    expect(prisma.verificationStatus.upsert).toHaveBeenCalled();
    expect(res.body.result.status).toBe("approved");
  });

  it("returns null status when no record exists", async () => {
    prisma.verificationStatus.findFirst.mockResolvedValue(null);

    const res = await request(app)
      .get("/v1/verification/status")
      .query({ email: "user@example.com" })
      .expect(200);

    expect(res.body).toEqual({ ok: true, status: null });
  });
});

describe("concierge intake drafts", () => {
  it("saves and retrieves draft payload", async () => {
    const email = `draft-${Date.now()}@example.com`;
    const userId = "draft-user";
    prisma.user.findUnique?.mockResolvedValue({
      id: userId,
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
