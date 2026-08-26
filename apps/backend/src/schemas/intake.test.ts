import { describe, expect, it } from "vitest";

import { intakeSubmitSchema, isAtLeastAge, normalizeBirthdateInput } from "./intake";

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

describe("intake birthdate validation", () => {
  it("normalizes MM/DD/YYYY input", () => {
    expect(normalizeBirthdateInput("02/17/1990")).toBe("1990-02-17");
  });

  it("handles 18+ boundary dates", () => {
    const reference = new Date(Date.UTC(2026, 1, 17)); // 2026-02-17
    expect(isAtLeastAge(2008, 2, 17, 18, reference)).toBe(true);
    expect(isAtLeastAge(2008, 2, 18, 18, reference)).toBe(false);
  });

  it("rejects underage submit payloads", () => {
    const payload = buildValidPayload();
    payload.basics.birthdate = "2010-01-01";
    expect(() => intakeSubmitSchema.parse(payload)).toThrowError("You must be 18+ to join Verami.");
  });
});

describe("intake location state", () => {
  it("accepts an optional state alongside legacy city and postal fields", () => {
    const payload = buildValidPayload();
    (payload.location as Record<string, unknown>).state = "TX";

    const parsed = intakeSubmitSchema.parse(payload);

    expect(parsed.location.state).toBe("TX");
  });
});

describe("intake politics consent gating", () => {
  it("allows skipped politics answers", () => {
    const payload = buildValidPayload();
    payload.preferences = { politicsConsent: false };
    const parsed = intakeSubmitSchema.parse(payload);
    expect(parsed.preferences.politicsConsent).toBe(false);
  });

  it("requires politics fields once consent is true", () => {
    const payload = buildValidPayload();
    payload.preferences = { politicsConsent: true };
    expect(() => intakeSubmitSchema.parse(payload)).toThrowError("Choose an option");
  });
});
