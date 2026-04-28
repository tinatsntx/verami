import { collectTrustRegistryIssues } from "../services/trustRegistry";

type RuntimeEnv = NodeJS.ProcessEnv;

type RuntimeSafetyIssue = {
  code: string;
  message: string;
};

const truthyValues = new Set(["1", "true", "yes", "on"]);
const weakSecretValues = new Set([
  "changeme",
  "change-me",
  "default",
  "dev-secret",
  "jwt-secret",
  "replace-me",
  "secret",
  "test-jwt-secret",
]);
const paypalVerifiedPlanEnvKeys = [
  "PAYPAL_PLAN_ID_VERAMI_MONTHLY",
  "PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP",
  "PAYPAL_PLAN_ID",
  "PAYPAL_VERAMI_PLAN_ID",
] as const;

function readEnv(env: RuntimeEnv, key: string): string | null {
  const value = env[key];
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function envEnabled(env: RuntimeEnv, key: string): boolean {
  const value = readEnv(env, key);
  if (!value) {
    return false;
  }
  return truthyValues.has(value.toLowerCase());
}

function isProduction(env: RuntimeEnv): boolean {
  return (readEnv(env, "NODE_ENV") ?? "development").toLowerCase() === "production";
}

function selectedPaymentsProvider(env: RuntimeEnv): "paypal" | "stripe" | "none" {
  const value = (readEnv(env, "PAYMENTS_PROVIDER") ?? "paypal").toLowerCase();
  if (value === "stripe") {
    return "stripe";
  }
  if (value === "none" || value === "disabled") {
    return "none";
  }
  return "paypal";
}

function selectedVerifyMode(env: RuntimeEnv): "mock" | "stripe" {
  return (readEnv(env, "VERIFY_MODE") ?? "mock").toLowerCase() === "stripe" ? "stripe" : "mock";
}

function profilerEnabled(env: RuntimeEnv): boolean {
  return (readEnv(env, "PROFILER_ENABLED") ?? "true").toLowerCase() !== "false";
}

function isWeakSecret(secret: string | null): boolean {
  if (!secret) {
    return true;
  }
  const normalized = secret.trim().toLowerCase();
  if (weakSecretValues.has(normalized)) {
    return true;
  }
  return secret.trim().length < 24;
}

function truthyFromEither(env: RuntimeEnv, keys: string[]): boolean {
  return keys.some((key) => envEnabled(env, key));
}

function configuredPayPalVerifiedPlan(env: RuntimeEnv): string | null {
  for (const key of paypalVerifiedPlanEnvKeys) {
    const value = readEnv(env, key);
    if (value) {
      return value;
    }
  }
  return null;
}

function isPayPalPlanId(value: string): boolean {
  return /^P-[A-Z0-9]+$/i.test(value.trim());
}

export function collectRuntimeSafetyIssues(env: RuntimeEnv = process.env): RuntimeSafetyIssue[] {
  if (!isProduction(env)) {
    return [];
  }

  const issues: RuntimeSafetyIssue[] = [];
  const allowStubTrustProviders = envEnabled(env, "ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION");
  const jwtSecret = readEnv(env, "JWT_SECRET") ?? readEnv(env, "JWT_ACCESS_SECRET");
  const emailJwtSecret = readEnv(env, "EMAIL_JWT_SECRET");
  const allowedOrigins = readEnv(env, "ALLOWED_ORIGINS") ?? readEnv(env, "FRONTEND_ORIGIN");
  const conciergeStateSecret = readEnv(env, "CONCIERGE_STATE_SECRET");

  if (envEnabled(env, "ALLOW_DEV_IMPERSONATION")) {
    issues.push({
      code: "DEV_IMPERSONATION_ENABLED",
      message: "ALLOW_DEV_IMPERSONATION must be disabled in production.",
    });
  }

  if (envEnabled(env, "ALLOW_DEV_ADMIN_BASIC")) {
    issues.push({
      code: "DEV_ADMIN_BASIC_ENABLED",
      message: "ALLOW_DEV_ADMIN_BASIC must be disabled in production.",
    });
  }

  if (isWeakSecret(jwtSecret)) {
    issues.push({
      code: "JWT_SECRET_WEAK",
      message: "JWT_SECRET or JWT_ACCESS_SECRET must be set to a strong production secret.",
    });
  }

  if (isWeakSecret(emailJwtSecret)) {
    issues.push({
      code: "EMAIL_JWT_SECRET_WEAK",
      message: "EMAIL_JWT_SECRET must be set to a strong production secret.",
    });
  }

  if (profilerEnabled(env) && isWeakSecret(conciergeStateSecret)) {
    issues.push({
      code: "CONCIERGE_STATE_SECRET_WEAK",
      message: "CONCIERGE_STATE_SECRET must be set to a strong production secret when the concierge profiler is enabled.",
    });
  }

  if (!allowedOrigins) {
    issues.push({
      code: "ALLOWED_ORIGINS_MISSING",
      message: "ALLOWED_ORIGINS or FRONTEND_ORIGIN must be configured in production.",
    });
  }

  const paymentsProvider = selectedPaymentsProvider(env);
  if (paymentsProvider === "paypal") {
    if (!readEnv(env, "PAYPAL_CLIENT_ID")) {
      issues.push({
        code: "PAYPAL_CLIENT_ID_MISSING",
        message: "PAYPAL_CLIENT_ID must be configured on the backend when PayPal payments are enabled in production.",
      });
    }

    if (!readEnv(env, "PAYPAL_CLIENT_SECRET")) {
      issues.push({
        code: "PAYPAL_CLIENT_SECRET_MISSING",
        message:
          "PAYPAL_CLIENT_SECRET must be configured on the backend when PayPal payments are enabled in production.",
      });
    }

    if (!readEnv(env, "PAYPAL_WEBHOOK_ID")) {
      issues.push({
        code: "PAYPAL_WEBHOOK_ID_MISSING",
        message: "PAYPAL_WEBHOOK_ID must be configured when PayPal payments are enabled in production.",
      });
    }

    const verifiedPlanId = configuredPayPalVerifiedPlan(env);
    if (!verifiedPlanId) {
      issues.push({
        code: "PAYPAL_VERIFIED_PLAN_ID_MISSING",
        message: `One PayPal verified membership plan env var must be configured in production: ${paypalVerifiedPlanEnvKeys.join(", ")}.`,
      });
    } else if (!isPayPalPlanId(verifiedPlanId)) {
      issues.push({
        code: "PAYPAL_VERIFIED_PLAN_ID_INVALID",
        message: "PayPal verified membership plan ID must be a real PayPal Billing Plan ID starting with P-.",
      });
    }
  }

  if (paymentsProvider === "stripe" && !readEnv(env, "STRIPE_WEBHOOK_SECRET")) {
    issues.push({
      code: "STRIPE_WEBHOOK_SECRET_MISSING",
      message: "STRIPE_WEBHOOK_SECRET must be configured when Stripe payments are enabled in production.",
    });
  }

  if (selectedVerifyMode(env) === "stripe" && !readEnv(env, "STRIPE_IDENTITY_WEBHOOK_SECRET")) {
    issues.push({
      code: "STRIPE_IDENTITY_WEBHOOK_SECRET_MISSING",
      message: "STRIPE_IDENTITY_WEBHOOK_SECRET must be configured when Stripe identity verification is enabled.",
    });
  }

  if (
    !allowStubTrustProviders &&
    truthyFromEither(env, ["ID_AGE_CHECK_ENABLED", "ENABLE_ID_AGE_CHECK_FALLBACK"])
  ) {
    issues.push({
      code: "ID_AGE_STUB_ENABLED",
      message:
        "ID age check fallback is stub-backed. Disable it in production or set ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION=true intentionally.",
    });
  }

  if (
    !allowStubTrustProviders &&
    truthyFromEither(env, ["SELFIE_AGE_GATE_ENABLED", "ENABLE_SELFIE_AGE_GATE"])
  ) {
    issues.push({
      code: "SELFIE_AGE_GATE_STUB_ENABLED",
      message:
        "Selfie age gate is heuristic-only. Disable it in production or set ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION=true intentionally.",
    });
  }

  collectTrustRegistryIssues(env).forEach((issue) => {
    issues.push({
      code: issue.code,
      message: issue.message,
    });
  });

  return issues;
}

export function assertRuntimeSafety(env: RuntimeEnv = process.env): void {
  const issues = collectRuntimeSafetyIssues(env);
  if (!issues.length) {
    return;
  }

  const details = issues.map((issue) => `- ${issue.code}: ${issue.message}`).join("\n");
  throw new Error(`[runtime-safety]\n${details}`);
}
