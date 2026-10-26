import jwt from "jsonwebtoken";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../services/userActivity", () => ({
  recordUserActivity: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../services/referralProgram", () => ({
  maybeHandleAcceptedUser: vi.fn().mockResolvedValue(undefined),
}));

import { createApp } from "../app";
import { prisma } from "../db/prisma";
import * as selfieAgeGateService from "../services/selfieAgeGate";

const JWT_SECRET = "test-jwt-secret";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const USER_EMAIL = "test@example.com";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = JWT_SECRET;
process.env.TRUST_MODE_SELFIE_REVIEW = "manual_review_only";

const app = createApp();
const token = jwt.sign({ sub: USER_ID }, JWT_SECRET);
const userFindUniqueMock = vi.spyOn(prisma.user, "findUnique");
const transactionMock = vi.spyOn(prisma, "$transaction");
const selfieAgeGateEnabledMock = vi.spyOn(selfieAgeGateService, "selfieAgeGateEnabled");
const txUserUpdateMock = vi.fn();
const txDraftUpsertMock = vi.fn();

function buildValidPayload() {
  return {
    account: {
      email: USER_EMAIL,
      otpConsent: true,
    },
    basics: {
      displayName: "Test User",
      birthdate: "1990-01-01",
      relationshipIntent: "long_term",
      genderIdentities: ["woman"],
      sexualOrientations: ["straight"],
      relationshipStyles: ["monogamous"],
    },
    location: {
      city: "Austin",
      availability: {
        timezone: "America/Chicago",
      },
    },
    preferences: {},
    dealbreakers: {
      lifestyle: {
        smoking: "no",
        drinking: "sometimes",
        wantsKids: "open",
      },
    },
    media: {},
    review: {
      matchmakingConsent: true,
      verificationConsent: true,
    },
  };
}

function mockUser(selfieStatus: string) {
  userFindUniqueMock.mockResolvedValue({
    id: USER_ID,
    email: USER_EMAIL,
    intakeComplete: false,
    valuesMap: { map: {} },
    phoneVerified: true,
    phoneVerifiedAt: new Date("2026-08-07T12:00:00.000Z"),
    phoneVerification: null,
    selfieStatus,
  } as never);
}

describe("POST /v1/intake/submit verification trust gates", () => {
  const originalFaceCheckMode = process.env.FACE_CHECK_MODE;
  afterEach(() => {
    if (originalFaceCheckMode === undefined) delete process.env.FACE_CHECK_MODE;
    else process.env.FACE_CHECK_MODE = originalFaceCheckMode;
  });

  beforeEach(() => {
    process.env.TRUST_MODE_SELFIE_REVIEW = "manual_review_only";
    process.env.FACE_CHECK_MODE = "off";
    userFindUniqueMock.mockReset();
    transactionMock.mockReset();
    selfieAgeGateEnabledMock.mockReset();
    txUserUpdateMock.mockReset();
    txDraftUpsertMock.mockReset();

    mockUser("approved");
    selfieAgeGateEnabledMock.mockReturnValue(false);
    txUserUpdateMock.mockResolvedValue({ id: USER_ID });
    txDraftUpsertMock.mockResolvedValue({ userId: USER_ID, status: "SUBMITTED" });
    transactionMock.mockImplementation(async (callback: unknown) => {
      if (typeof callback !== "function") {
        throw new Error("Unexpected batch transaction in intake verification test");
      }
      return callback({
        $queryRaw: vi.fn().mockResolvedValue([{ id: USER_ID }]),
        user: { update: txUserUpdateMock, findUnique: userFindUniqueMock },
        intakeDraft: { upsert: txDraftUpsertMock },
      });
    });
  });

  it.each([
    ["none", "selfie_verification_required"],
    ["pending", "selfie_verification_pending"],
    ["needs_manual_review", "selfie_verification_pending"],
    ["rejected", "selfie_verification_retry_required"],
  ])("blocks a required baseline selfie in state %s", async (selfieStatus, reason) => {
    mockUser(selfieStatus);

    const response = await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${token}`)
      .send(buildValidPayload())
      .expect(403);

    expect(response.body?.error?.details).toMatchObject({ reason, selfieStatus });
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("keeps verified phone status as the first intake trust requirement", async () => {
    mockUser("approved");
    userFindUniqueMock.mockResolvedValue({
      id: USER_ID,
      email: USER_EMAIL,
      intakeComplete: false,
      valuesMap: { map: {} },
      phoneVerified: false,
      phoneVerifiedAt: null,
      phoneVerification: null,
      selfieStatus: "approved",
    } as never);

    const response = await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${token}`)
      .send(buildValidPayload())
      .expect(403);

    expect(response.body?.error?.details?.reason).toBe("phone_verification_required");
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("allows an approved baseline selfie to reach persistence", async () => {
    await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${token}`)
      .send(buildValidPayload())
      .expect(200);

    expect(transactionMock).toHaveBeenCalledOnce();
  });

  it.each(["disabled", "internal_eval_only"])(
    "does not require baseline approval when selfie trust mode is %s",
    async (mode) => {
      process.env.TRUST_MODE_SELFIE_REVIEW = mode;
      mockUser("none");

      await request(app)
        .post("/v1/intake/submit")
        .set("Authorization", `Bearer ${token}`)
        .send(buildValidPayload())
        .expect(200);

      expect(transactionMock).toHaveBeenCalledOnce();
    },
  );

  it.each(["optional", "required_for_matching", "required_for_messaging"])(
    "does not apply FACE_CHECK_MODE=%s at the intake boundary",
    async (mode) => {
      process.env.FACE_CHECK_MODE = mode;

      await request(app)
        .post("/v1/intake/submit")
        .set("Authorization", `Bearer ${token}`)
        .send(buildValidPayload())
        .expect(200);

      expect(transactionMock).toHaveBeenCalledOnce();
    },
  );
});
