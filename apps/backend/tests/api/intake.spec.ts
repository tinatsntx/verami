import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/services/userActivity", () => ({
  recordUserActivity: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../src/services/referralProgram", () => ({
  maybeHandleAcceptedUser: vi.fn().mockResolvedValue(undefined),
}));

import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import * as verifyModule from "../../src/verify";
import * as selfieAgeGateService from "../../src/services/selfieAgeGate";
import * as idAgeCheckService from "../../src/services/idAgeCheck";

const app = createApp();
const JWT_SECRET = "test-jwt-secret";
process.env.JWT_SECRET = JWT_SECRET;
const tokenFor = (userId: string) => jwt.sign({ sub: userId }, JWT_SECRET);

const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
const transactionMock = vi.spyOn(prisma, "$transaction");
const txUserUpdateMock = vi.fn();
const txDraftUpsertMock = vi.fn();
const startDocumentCheckMock = vi.spyOn(verifyModule, "startDocumentCheck");
const selfieAgeGateEnabledMock = vi.spyOn(selfieAgeGateService, "selfieAgeGateEnabled");
const getSelfieAgeGateStateMock = vi.spyOn(selfieAgeGateService, "getSelfieAgeGateState");
const isSelfieAgeGateEligibleMock = vi.spyOn(selfieAgeGateService, "isSelfieAgeGateEligible");
const idAgeCheckFallbackEnabledMock = vi.spyOn(idAgeCheckService, "idAgeCheckFallbackEnabled");
const getIdAgeCheckStateMock = vi.spyOn(idAgeCheckService, "getIdAgeCheckState");
const isIdAgeCheckPassedMock = vi.spyOn(idAgeCheckService, "isIdAgeCheckPassed");

describe("intake submission", () => {
  beforeEach(() => {
    userFindUniqueMock.mockReset();
    transactionMock.mockReset();
    txUserUpdateMock.mockReset();
    txDraftUpsertMock.mockReset();
    selfieAgeGateEnabledMock.mockReset();
    getSelfieAgeGateStateMock.mockReset();
    isSelfieAgeGateEligibleMock.mockReset();
    idAgeCheckFallbackEnabledMock.mockReset();
    getIdAgeCheckStateMock.mockReset();
    isIdAgeCheckPassedMock.mockReset();

    txUserUpdateMock.mockResolvedValue({ id: "user-1" });
    txDraftUpsertMock.mockResolvedValue({});
    transactionMock.mockImplementation(async (callback: any) => callback({
      $queryRaw: vi.fn().mockResolvedValue([{ id: "user-1" }]),
      profile: { findUnique: vi.fn().mockResolvedValue({ photos: [] }) },
      user: { findUnique: userFindUniqueMock, update: txUserUpdateMock },
      intakeDraft: { upsert: txDraftUpsertMock },
    }));
    selfieAgeGateEnabledMock.mockReturnValue(false);
    idAgeCheckFallbackEnabledMock.mockReturnValue(false);
  });

  it("strips optional intake fields and keeps them absent in the submission payload", async () => {
    const email = `no-phantom-${Date.now()}@example.com`;
    const payload = {
      account: {
        email,
        phone: "+1 212 555 1010",
        otpConsent: true,
      },
      basics: {
        displayName: "Jordan",
        birthdate: "1990-05-17",
        pronouns: "they/them",
        relationshipIntent: "long_term",
      },
      location: {
        city: "Dallas",
        coordinates: { latitude: 32.7767, longitude: -96.797 },
        willingToTravelKm: 30,
        availability: {
          timezone: "America/Chicago",
        },
      },
      preferences: {
        ageMin: 28,
        ageMax: 38,
        values: ["Kindness"],
      },
      dealbreakers: {
        mustNot: ["Smoking"],
        lifestyle: {
          smoking: "no",
          drinking: "no",
          wantsKids: "open",
        },
        safety: [],
      },
      media: {
        photos: [],
        selfieVerified: false,
      },
      review: {
        matchmakingConsent: true,
        verificationConsent: true,
        notesForMatchmaker: "",
      },
    };

    userFindUniqueMock.mockResolvedValue({
      id: "user-1",
      email,
      intakeComplete: false,
      valuesMap: { map: {} },
      phoneVerified: true,
      phoneVerifiedAt: new Date("2026-08-07T12:00:00.000Z"),
      phoneVerification: null,
      selfieStatus: "approved",
    } as any);

    const res = await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${tokenFor("user-1")}`)
      .send(payload)
      .expect(200);

    expect(res.body.ok).toBe(true);
    expect(res.body.submission.location.availability).toEqual({ timezone: "America/Chicago" });
    expect(res.body.submission.preferences).not.toHaveProperty("interests");
  });

  it("requires ID fallback when selfie age gate flags the user", async () => {
    const email = `id-fallback-${Date.now()}@example.com`;
    selfieAgeGateEnabledMock.mockReturnValue(true);
    idAgeCheckFallbackEnabledMock.mockReturnValue(true);
    userFindUniqueMock.mockResolvedValue({
      id: "user-id-fallback",
      email,
      intakeComplete: false,
      valuesMap: { map: {} },
      phoneVerified: true,
      phoneVerifiedAt: new Date("2026-08-07T12:00:00.000Z"),
      phoneVerification: null,
      selfieStatus: "approved",
    } as any);
    getSelfieAgeGateStateMock.mockResolvedValue({
      enabled: true,
      bucket: "unsure",
      checkedAt: new Date().toISOString(),
      reasonCodes: ["lighting_unclear"],
      retriesRemaining: 0,
      requiresIdAgeCheck: true,
      blocked: false,
    });
    isSelfieAgeGateEligibleMock.mockReturnValue(false);
    getIdAgeCheckStateMock.mockResolvedValue({
      enabled: true,
      required: true,
      status: "required",
      ageVerified: null,
      faceMatch: null,
      checkedAt: null,
      reasonCodes: [],
      providerCheckId: null,
    });
    isIdAgeCheckPassedMock.mockReturnValue(false);

    const payload = {
      account: {
        email,
        phone: "+1 212 555 1010",
        otpConsent: true,
      },
      basics: {
        displayName: "Jordan",
        birthdate: "1990-05-17",
        pronouns: "they/them",
        relationshipIntent: "long_term",
      },
      location: {
        city: "Dallas",
        coordinates: { latitude: 32.7767, longitude: -96.797 },
        willingToTravelKm: 30,
        availability: {
          timezone: "America/Chicago",
        },
      },
      preferences: {
        ageMin: 28,
        ageMax: 38,
        values: ["Kindness"],
      },
      dealbreakers: {
        mustNot: ["Smoking"],
        lifestyle: {
          smoking: "no",
          drinking: "no",
          wantsKids: "open",
        },
        safety: [],
      },
      media: {
        photos: [],
        selfieVerified: false,
      },
      review: {
        matchmakingConsent: true,
        verificationConsent: true,
        notesForMatchmaker: "",
      },
    };

    const res = await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${tokenFor("user-id-fallback")}`)
      .send(payload)
      .expect(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(res.body.error.details?.reason).toBe("id_age_check_required");
    expect(txUserUpdateMock).not.toHaveBeenCalled();
  });
});

describe("verification document flow", () => {
  beforeEach(() => {
    userFindUniqueMock.mockReset();
    startDocumentCheckMock.mockReset();
  });

  it("rejects document verification when consent is missing", async () => {
    userFindUniqueMock.mockResolvedValue({
      id: "user-403",
      email: "noconset@example.com",
      profile: { consentVerification: false },
    } as any);

    const res = await request(app)
      .post("/v1/verification/document/start")
      .set("Authorization", `Bearer ${tokenFor("user-403")}`)
      .send({ email: "noconset@example.com", documentType: "passport" })
      .expect(403);

    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(res.body.error.details?.reason).toBe("verification_consent_required");
    expect(startDocumentCheckMock).not.toHaveBeenCalled();
  });
});
