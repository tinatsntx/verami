import request from "supertest";
import type { Express } from "express";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let app: Express;
let faceCheckEnabledMock: ReturnType<typeof vi.spyOn>;
let getFaceCheckStateMock: ReturnType<typeof vi.spyOn>;
let selfieAgeGateEnabledMock: ReturnType<typeof vi.spyOn>;
let userFindUniqueMock: ReturnType<typeof vi.spyOn>;

function buildValidPayload() {
  return {
    account: {
      email: "test@example.com",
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

describe("POST /v1/intake/submit live face check gating", () => {
  beforeAll(async () => {
    process.env.NODE_ENV = "test";
    process.env.PAYPAL_CLIENT_ID = "test-paypal-client";
    process.env.PAYPAL_CLIENT_SECRET = "test-paypal-secret";
    process.env.PAYPAL_WEBHOOK_ID = "test-paypal-webhook";
    process.env.STRIPE_SECRET_KEY = "sk_test_stub";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_stub";

    const [appModule, faceCheckServiceModule, selfieAgeGateModule, prismaModule] = await Promise.all([
      import("../app.js"),
      import("../services/faceCheck.js"),
      import("../services/selfieAgeGate.js"),
      import("../db/prisma.js"),
    ]);

    faceCheckEnabledMock = vi.spyOn(faceCheckServiceModule, "faceCheckEnabled");
    getFaceCheckStateMock = vi.spyOn(faceCheckServiceModule, "getFaceCheckState");
    selfieAgeGateEnabledMock = vi.spyOn(selfieAgeGateModule, "selfieAgeGateEnabled");
    userFindUniqueMock = vi.spyOn(prismaModule.prisma.user, "findUnique");

    app = appModule.createApp();
  });

  beforeEach(() => {
    faceCheckEnabledMock.mockReset();
    getFaceCheckStateMock.mockReset();
    selfieAgeGateEnabledMock.mockReset();
    userFindUniqueMock.mockReset();

    faceCheckEnabledMock.mockReturnValue(true);
    selfieAgeGateEnabledMock.mockReturnValue(false);
    userFindUniqueMock.mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
      valuesMap: { map: {} },
    });
  });

  it("rejects submit until the live face check has passed", async () => {
    getFaceCheckStateMock.mockResolvedValue({
      enabled: true,
      mode: "optional",
      status: "needs_retry",
      lastReason: "left_pose_change_too_small",
      passedAt: null,
      duplicateRiskScore: null,
      latestAttemptId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      nextAction: "retry",
    });

    const response = await request(app).post("/v1/intake/submit").send(buildValidPayload()).expect(403);

    expect(response.body?.error?.details?.reason).toBe("facecheck_required");
    expect(response.body?.error?.details?.faceCheck?.status).toBe("needs_retry");
  });
});
