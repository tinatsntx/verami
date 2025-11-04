import { inferTraits, type TraitEvidence } from "../src";

describe("sensitive trait consent", () => {
  const originalEnv = process.env.SENSITIVE_PREFS_ENABLED;

  beforeEach(() => {
    process.env.SENSITIVE_PREFS_ENABLED = "1";
  });

  afterEach(() => {
    process.env.SENSITIVE_PREFS_ENABLED = originalEnv;
  });

  const evidence: TraitEvidence = {
    intake: {
      height_cm: 183,
      body_profile: "athletic",
      ethnicity: ["Hispanic", "White"],
      ethnicity_pref: ["Hispanic"],
      religion_importance: "medium"
    }
  };

  it("omits sensitive traits without consent", () => {
    const result = inferTraits(evidence, { sensitiveConsent: false });
    expect(result.traits.height_cm).toBeUndefined();
    expect(result.meta?.sensitive?.consent).toBe(false);
  });

  it("includes sensitive traits with consent + flag", () => {
    const result = inferTraits(evidence, { sensitiveConsent: true });
    expect(result.traits.height_cm).toMatchObject({ value: 183, confidence: expect.any(Number) });
    expect(result.traits.body_profile?.value).toBe("athletic");
    expect(result.traits.ethnicity?.value).toEqual(["Hispanic", "White"]);
    expect(result.meta?.sensitive?.consent).toBe(true);
  });
});
