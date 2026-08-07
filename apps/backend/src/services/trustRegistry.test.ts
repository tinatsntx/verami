import { describe, expect, it } from "vitest";

import {
  collectTrustRegistryIssues,
  getBaselineSelfieIntakePolicy,
  getTrustFeatureStatuses,
} from "./trustRegistry";

describe("trustRegistry", () => {
  it("fails closed in production when trust modes are not explicit", () => {
    const issues = collectTrustRegistryIssues({
      NODE_ENV: "production",
      PHONE_VERIFICATION_PROVIDER: "twilio",
      TWILIO_ACCOUNT_SID: "sid",
      TWILIO_AUTH_TOKEN: "token",
      TWILIO_VERIFY_SERVICE_SID: "service",
    });

    expect(issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        "TRUST_MODE_PHONE_VERIFICATION_MISSING",
        "TRUST_MODE_SELFIE_REVIEW_MISSING",
        "TRUST_MODE_LAUNCH_GATE_MISSING",
      ]),
    );
  });

  it("marks an explicitly disabled production feature as disabled instead of silently inferring a mode", () => {
    const statuses = getTrustFeatureStatuses({
      NODE_ENV: "production",
      TRUST_MODE_PHONE_VERIFICATION: "vendor_backed",
      TRUST_MODE_SELFIE_REVIEW: "manual_review_only",
      TRUST_MODE_SELFIE_AGE_GATE: "disabled",
      TRUST_MODE_ID_AGE_CHECK: "disabled",
      TRUST_MODE_FACE_CHECK: "disabled",
      TRUST_MODE_CHEMISTRY: "disabled",
      TRUST_MODE_CREDENTIAL_CLAIMS: "manual_review_only",
      TRUST_MODE_LAUNCH_GATE: "internal_eval_only",
      PHONE_VERIFICATION_PROVIDER: "twilio",
      TWILIO_ACCOUNT_SID: "sid",
      TWILIO_AUTH_TOKEN: "token",
      TWILIO_VERIFY_SERVICE_SID: "service",
    });

    const chemistry = statuses.find((item) => item.key === "chemistry");
    expect(chemistry).toMatchObject({
      mode: "disabled",
      health: "disabled",
      disabledReason: "Chemistry is disabled.",
    });
  });

  it("rejects invalid vendor-backed claims for internal-only trust features", () => {
    const issues = collectTrustRegistryIssues({
      TRUST_MODE_PHONE_VERIFICATION: "vendor_backed",
      TRUST_MODE_SELFIE_REVIEW: "manual_review_only",
      TRUST_MODE_SELFIE_AGE_GATE: "manual_review_only",
      TRUST_MODE_ID_AGE_CHECK: "manual_review_only",
      TRUST_MODE_FACE_CHECK: "vendor_backed",
      TRUST_MODE_CHEMISTRY: "vendor_backed",
      TRUST_MODE_CREDENTIAL_CLAIMS: "manual_review_only",
      TRUST_MODE_LAUNCH_GATE: "internal_eval_only",
      FACE_CHECK_ENABLED: "true",
      CHEMISTRY_ENABLED: "true",
      CHEMISTRY_MODE: "on",
    });

    expect(issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        "TRUST_MODE_FACE_CHECK_STUB_INVALID",
        "TRUST_MODE_CHEMISTRY_INVALID",
        "TRUST_MODE_CHEMISTRY_STUB_INVALID",
      ]),
    );
  });

  it.each([
    ["manual_review_only", true],
    ["disabled", false],
    ["internal_eval_only", false],
  ] as const)(
    "sets baseline selfie intake requirement for production mode %s to %s",
    (mode, requiredForIntake) => {
      const policy = getBaselineSelfieIntakePolicy({
        NODE_ENV: "production",
        TRUST_MODE_SELFIE_REVIEW: mode,
      });

      expect(policy).toMatchObject({ mode, requiredForIntake });
    },
  );
});
