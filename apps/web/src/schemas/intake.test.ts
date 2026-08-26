import { describe, expect, it } from "vitest";

import { buildSubmitPayload, createEmptyDraft, evaluateBirthdate } from "./intake";

function buildValidDraft() {
  const draft = createEmptyDraft();
  draft.account.email = "test@example.com";
  draft.account.otpConsent = true;
  draft.basics.displayName = "Test User";
  draft.basics.birthdate = "1994-01-01";
  draft.basics.relationshipIntent = "long_term";
  draft.basics.genderIdentities = ["woman"];
  draft.basics.sexualOrientations = ["straight"];
  draft.basics.relationshipStyles = ["monogamous"];
  draft.location.city = "Austin";
  draft.location.availability!.timezone = "America/Chicago";
  draft.dealbreakers.lifestyle!.smoking = "no";
  draft.dealbreakers.lifestyle!.drinking = "sometimes";
  draft.dealbreakers.lifestyle!.wantsKids = "open";
  draft.review.matchmakingConsent = true;
  draft.review.verificationConsent = true;
  return draft;
}

describe("evaluateBirthdate", () => {
  it("handles birthday edge cases around age 18", () => {
    const reference = new Date(Date.UTC(2026, 1, 17)); // 2026-02-17
    expect(evaluateBirthdate("02/17/2008", reference).status).toBe("valid");
    expect(evaluateBirthdate("02/18/2008", reference).status).toBe("underage");
  });
});

describe("intake submit schema", () => {
  it("preserves a separately captured state for launch re-checks", () => {
    const draft = buildValidDraft();
    draft.location.state = "TX";

    expect(buildSubmitPayload(draft).location.state).toBe("TX");
  });

  it("rejects under-18 birthdates", () => {
    const draft = buildValidDraft();
    draft.basics.birthdate = "2010-01-01";
    expect(() => buildSubmitPayload(draft)).toThrowError("You must be 18+ to join Verami.");
  });

  it("allows politics to be skipped without requiring fields", () => {
    const draft = buildValidDraft();
    draft.preferences.politicsConsent = false;
    const payload = buildSubmitPayload(draft);
    expect(payload.preferences.politicsConsent).toBe(false);
    expect(payload.preferences.politicalLeaning).toBeUndefined();
  });

  it("requires politics fields after consent", () => {
    const draft = buildValidDraft();
    draft.preferences.politicsConsent = true;
    expect(() => buildSubmitPayload(draft)).toThrowError("Choose an option");
  });
});
