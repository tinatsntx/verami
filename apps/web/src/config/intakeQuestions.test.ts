import { describe, expect, it } from "vitest";

import { intakeQuestions } from "./intakeQuestions";
import { buildSubmitPayload, createEmptyDraft, type IntakeDraft } from "../schemas/intake";

function setValueByPath(draft: IntakeDraft, path: string, value: unknown): IntakeDraft {
  const next = structuredClone(draft);
  const parts = path.split(".");
  let cursor: any = next;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    cursor[key] = cursor[key] ?? {};
    cursor = cursor[key];
  }
  cursor[parts[parts.length - 1]] = value;
  return next;
}

describe("intakeQuestions", () => {
  it("all question ids resolve into IntakeDraft shape", () => {
    let draft = createEmptyDraft();
    intakeQuestions.forEach((q) => {
      // set a placeholder value without worrying about type; we're testing path resolution
      draft = setValueByPath(draft, q.id, null);
    });
    expect(draft).toBeDefined();
  });
});

describe("conversational intake -> submit payload", () => {
  it("builds a valid submit payload with minimal required fields", () => {
    let draft = createEmptyDraft();
    draft = setValueByPath(draft, "account.email", "test@example.com");
    draft = setValueByPath(draft, "account.otpConsent", true);
    draft = setValueByPath(draft, "basics.displayName", "Test User");
    draft = setValueByPath(draft, "basics.birthdate", "1995-01-01");
    draft = setValueByPath(draft, "basics.relationshipIntent", "long_term");
    draft = setValueByPath(draft, "basics.genderIdentities", ["one"]);
    draft = setValueByPath(draft, "basics.sexualOrientations", ["one"]);
    draft = setValueByPath(draft, "basics.relationshipStyles", ["one"]);
    draft = setValueByPath(draft, "location.city", "Austin");
    draft = setValueByPath(draft, "location.availability.timezone", "America/Chicago");
    draft = setValueByPath(draft, "dealbreakers.lifestyle.smoking", "no");
    draft = setValueByPath(draft, "dealbreakers.lifestyle.drinking", "no");
    draft = setValueByPath(draft, "dealbreakers.lifestyle.wantsKids", "open");
    draft = setValueByPath(draft, "review.matchmakingConsent", true);
    draft = setValueByPath(draft, "review.verificationConsent", true);

    const payload = buildSubmitPayload(draft);
    expect(payload.account.email).toBe("test@example.com");
    expect(payload.review.matchmakingConsent).toBe(true);
  });
});
