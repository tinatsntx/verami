import { describe, expect, it } from "vitest";

import { collectRuntimeSafetyIssues } from "./runtimeSafety";

describe("collectRuntimeSafetyIssues", () => {
  it("flags unsafe production bypass and missing secrets", () => {
    const issues = collectRuntimeSafetyIssues({
      NODE_ENV: "production",
      ALLOW_DEV_IMPERSONATION: "true",
      ALLOW_DEV_ADMIN_BASIC: "true",
      JWT_SECRET: "test-jwt-secret",
      EMAIL_JWT_SECRET: "dev-secret",
      PAYMENTS_PROVIDER: "paypal",
    });

    expect(issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining([
        "DEV_IMPERSONATION_ENABLED",
        "DEV_ADMIN_BASIC_ENABLED",
        "JWT_SECRET_WEAK",
        "EMAIL_JWT_SECRET_WEAK",
        "CONCIERGE_STATE_SECRET_WEAK",
        "ALLOWED_ORIGINS_MISSING",
        "PAYPAL_CLIENT_ID_MISSING",
        "PAYPAL_CLIENT_SECRET_MISSING",
        "PAYPAL_WEBHOOK_ID_MISSING",
        "PAYPAL_VERIFIED_PLAN_ID_MISSING",
      ]),
    );
  });

  it("flags stub-backed trust features in production unless explicitly allowed", () => {
    const issues = collectRuntimeSafetyIssues({
      NODE_ENV: "production",
      JWT_SECRET: "this-is-a-long-and-valid-production-secret",
      EMAIL_JWT_SECRET: "another-long-production-email-secret",
      CONCIERGE_STATE_SECRET: "yet-another-long-and-valid-production-secret",
      ALLOWED_ORIGINS: "https://app.example.com",
      PAYMENTS_PROVIDER: "none",
      ID_AGE_CHECK_ENABLED: "true",
      SELFIE_AGE_GATE_ENABLED: "true",
    });

    expect(issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["ID_AGE_STUB_ENABLED", "SELFIE_AGE_GATE_STUB_ENABLED"]),
    );
  });

  it("passes for a hardened production configuration", () => {
    const issues = collectRuntimeSafetyIssues({
      NODE_ENV: "production",
      JWT_SECRET: "this-is-a-long-and-valid-production-secret",
      EMAIL_JWT_SECRET: "another-long-production-email-secret",
      CONCIERGE_STATE_SECRET: "yet-another-long-and-valid-production-secret",
      ALLOWED_ORIGINS: "https://app.example.com",
      PAYMENTS_PROVIDER: "paypal",
      PAYPAL_CLIENT_ID: "paypal-client-id",
      PAYPAL_CLIENT_SECRET: "paypal-client-secret",
      PAYPAL_WEBHOOK_ID: "WH-12345",
      PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP: "P-VERAMI12345",
      PHONE_VERIFICATION_PROVIDER: "twilio",
      TWILIO_ACCOUNT_SID: "AC12345",
      TWILIO_AUTH_TOKEN: "twilio-auth-token",
      TWILIO_VERIFY_SERVICE_SID: "VA12345",
      TRUST_MODE_PHONE_VERIFICATION: "vendor_backed",
      TRUST_MODE_SELFIE_REVIEW: "manual_review_only",
      TRUST_MODE_SELFIE_AGE_GATE: "disabled",
      TRUST_MODE_ID_AGE_CHECK: "disabled",
      TRUST_MODE_FACE_CHECK: "disabled",
      TRUST_MODE_CHEMISTRY: "disabled",
      TRUST_MODE_CREDENTIAL_CLAIMS: "manual_review_only",
      TRUST_MODE_LAUNCH_GATE: "internal_eval_only",
    });

    expect(issues).toEqual([]);
  });

  it("flags malformed PayPal membership plan IDs in production", () => {
    const issues = collectRuntimeSafetyIssues({
      NODE_ENV: "production",
      JWT_SECRET: "this-is-a-long-and-valid-production-secret",
      EMAIL_JWT_SECRET: "another-long-production-email-secret",
      CONCIERGE_STATE_SECRET: "yet-another-long-and-valid-production-secret",
      ALLOWED_ORIGINS: "https://app.example.com",
      PAYMENTS_PROVIDER: "paypal",
      PAYPAL_CLIENT_ID: "paypal-client-id",
      PAYPAL_CLIENT_SECRET: "paypal-client-secret",
      PAYPAL_WEBHOOK_ID: "WH-12345",
      PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP: "verami_monthly_19",
      PHONE_VERIFICATION_PROVIDER: "twilio",
      TWILIO_ACCOUNT_SID: "AC12345",
      TWILIO_AUTH_TOKEN: "twilio-auth-token",
      TWILIO_VERIFY_SERVICE_SID: "VA12345",
      TRUST_MODE_PHONE_VERIFICATION: "vendor_backed",
      TRUST_MODE_SELFIE_REVIEW: "manual_review_only",
      TRUST_MODE_SELFIE_AGE_GATE: "disabled",
      TRUST_MODE_ID_AGE_CHECK: "disabled",
      TRUST_MODE_FACE_CHECK: "disabled",
      TRUST_MODE_CHEMISTRY: "disabled",
      TRUST_MODE_CREDENTIAL_CLAIMS: "manual_review_only",
      TRUST_MODE_LAUNCH_GATE: "internal_eval_only",
    });

    expect(issues.map((issue) => issue.code)).toContain("PAYPAL_VERIFIED_PLAN_ID_INVALID");
  });

  it("allows production without a concierge profiler secret only when the profiler is disabled", () => {
    const issues = collectRuntimeSafetyIssues({
      NODE_ENV: "production",
      JWT_SECRET: "this-is-a-long-and-valid-production-secret",
      EMAIL_JWT_SECRET: "another-long-production-email-secret",
      ALLOWED_ORIGINS: "https://app.example.com",
      PAYMENTS_PROVIDER: "none",
      PROFILER_ENABLED: "false",
    });

    expect(issues.map((issue) => issue.code)).not.toContain("CONCIERGE_STATE_SECRET_WEAK");
  });
});
