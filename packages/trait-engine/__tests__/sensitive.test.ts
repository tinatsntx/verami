import { inferTraits, type TraitEvidence } from "../src";

describe("sensitive trait consent", () => {
  const originalEnabled = process.env.SENSITIVE_PREFS_ENABLED;
  const originalStrict = process.env.SENSITIVE_PREFS_STRICT_OPTIN;
  const originalImplicit = process.env.SENSITIVE_PREFS_DEV_ALLOW_IMPLICIT;

  beforeEach(() => {
    process.env.SENSITIVE_PREFS_ENABLED = "1";
    process.env.SENSITIVE_PREFS_STRICT_OPTIN = "1";
    delete process.env.SENSITIVE_PREFS_DEV_ALLOW_IMPLICIT;
  });

  afterEach(() => {
    process.env.SENSITIVE_PREFS_ENABLED = originalEnabled;
    if (typeof originalStrict === "string") process.env.SENSITIVE_PREFS_STRICT_OPTIN = originalStrict;
    else delete process.env.SENSITIVE_PREFS_STRICT_OPTIN;
    if (typeof originalImplicit === "string") process.env.SENSITIVE_PREFS_DEV_ALLOW_IMPLICIT = originalImplicit;
    else delete process.env.SENSITIVE_PREFS_DEV_ALLOW_IMPLICIT;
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

  it("allows dev implicit consent when strict opt-in is disabled", () => {
    process.env.SENSITIVE_PREFS_STRICT_OPTIN = "0";
    process.env.SENSITIVE_PREFS_DEV_ALLOW_IMPLICIT = "1";
    const result = inferTraits(evidence, { sensitiveConsent: false });
    expect(result.traits.height_cm).toMatchObject({ value: 183, confidence: expect.any(Number) });
    expect(result.meta?.sensitive?.consent).toBe(true);
  });
});
