import request from "supertest";
import jwt from "jsonwebtoken";
import { describe, expect, it, vi } from "vitest";

vi.mock("../services/userActivity", () => ({
  recordUserActivity: vi.fn().mockResolvedValue(undefined),
}));

import { createApp } from "../app";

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

describe("POST /v1/intake/submit validation", () => {
  const app = createApp();
  const token = jwt.sign({ sub: "11111111-1111-4111-8111-111111111111" }, "test-jwt-secret");

  it("rejects underage birthdates", async () => {
    const payload = buildValidPayload();
    payload.basics.birthdate = "2010-01-01";

    const res = await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${token}`)
      .send(payload)
      .expect(400);
    expect(res.body?.error?.code).toBe("VALIDATION_ERROR");
    expect(res.body?.error?.details?.fields?.["basics.birthdate"]?.[0]).toContain("18+");
  });

  it("requires politics answers when consent is true", async () => {
    const payload = buildValidPayload();
    payload.preferences = { politicsConsent: true };

    const res = await request(app)
      .post("/v1/intake/submit")
      .set("Authorization", `Bearer ${token}`)
      .send(payload)
      .expect(400);
    expect(res.body?.error?.code).toBe("VALIDATION_ERROR");
    expect(res.body?.error?.details?.fields?.["preferences.politicalLeaning"]?.[0]).toContain("Choose");
  });
});
