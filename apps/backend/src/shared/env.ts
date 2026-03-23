import { env as sharedEnv, type Env as SharedEnv } from "@duet/config";

type VerifyMode = "mock" | "stripe";

type ExtraEnv = {
  STRIPE_SECRET?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_IDENTITY_WEBHOOK_SECRET?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PUBLISHABLE_KEY?: string;
  STRIPE_VERAMI_MONTHLY_PRICE_ID?: string;
  STRIPE_API_VERSION: string;
  PAYMENTS_PROVIDER?: string;
  SELFIE_STORAGE_PROVIDER?: string;
  SELFIE_S3_BUCKET?: string;
  SELFIE_S3_REGION?: string;
  SELFIE_S3_ENDPOINT?: string;
  SELFIE_S3_ACCESS_KEY_ID?: string;
  SELFIE_S3_SECRET_ACCESS_KEY?: string;
  VERIFY_MODE: VerifyMode;
  ENABLE_IDENTITY: boolean;
  PAYPAL_CLIENT_ID?: string;
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_WEBHOOK_ID?: string;
  PAYPAL_ENV?: string;
  PAYPAL_BASE_URL?: string;
  PAYPAL_PLAN_ID_VERAMI_MONTHLY?: string;
  PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP?: string;
  PAYPAL_PLAN_ID_FOUNDING_VERIFIED?: string;
  PAYPAL_PLAN_ID_VERAMI_FOUNDING?: string;
  PAYPAL_PLAN_ID_FOUNDING?: string;
  PAYPAL_PLAN_ID_FOUNDING_MONTHLY?: string;
  PAYPAL_PLAN_ID?: string;
  PAYPAL_AUTO_CREATE_PLAN?: string;
  FOUNDING_VERIFIED_SEAT_CAP?: string;
  FOUNDING_SEAT_CAP?: string;
  APP_URL?: string;
  PERSONA_API_KEY?: string;
  PERSONA_INQUIRY_TEMPLATE_ID?: string;
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_VERIFY_SERVICE_SID?: string;
  SELFIE_BUCKET_URL?: string;
  SELFIE_BUCKET_REGION?: string;
  SELFIE_BUCKET_ENDPOINT?: string;
  SELFIE_BUCKET_ACCESS_KEY?: string;
  SELFIE_BUCKET_SECRET_KEY?: string;
  SELFIE_CAPTURE_BASE_URL?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  JWT_SECRET?: string;
  ALLOW_DEV_IMPERSONATION?: string;
  OTP_TEST_MODE?: string;
};

export type BackendEnv = SharedEnv & ExtraEnv;
export type BackendEnvKey = keyof BackendEnv;

const truthyValues = new Set(["1", "true", "yes", "on"]);
const falsyValues = new Set(["0", "false", "no", "off"]);

function readEnvValue(name: string): string | undefined {
  const value = process.env[name];
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function parseVerifyMode(input?: string): VerifyMode {
  if (!input) {
    return "mock";
  }
  const normalized = input.trim().toLowerCase();
  return normalized === "stripe" ? "stripe" : "mock";
}

function parsePaymentsProvider(input?: string): "paypal" | "stripe" | "none" {
  if (!input) {
    return "paypal";
  }
  const normalized = input.trim().toLowerCase();
  if (normalized === "stripe") {
    return "stripe";
  }
  if (normalized === "none" || normalized === "disabled") {
    return "none";
  }
  return "paypal";
}

function parseBoolean(input: string | undefined, defaultValue: boolean) {
  if (!input) {
    return defaultValue;
  }
  const normalized = input.trim().toLowerCase();
  if (truthyValues.has(normalized)) {
    return true;
  }
  if (falsyValues.has(normalized)) {
    return false;
  }
  return defaultValue;
}

const stripeSecretKey =
  readEnvValue("STRIPE_SECRET_KEY") ??
  readEnvValue("STRIPE_SECRET") ??
  (process.env.NODE_ENV === "test" ? "test-stripe-secret" : undefined);

const runtimeEnv: BackendEnv = {
  ...sharedEnv,
  JWT_SECRET: readEnvValue("JWT_SECRET"),
  ALLOW_DEV_IMPERSONATION: readEnvValue("ALLOW_DEV_IMPERSONATION"),
  STRIPE_SECRET: readEnvValue("STRIPE_SECRET"),
  STRIPE_SECRET_KEY: stripeSecretKey,
  STRIPE_IDENTITY_WEBHOOK_SECRET: readEnvValue("STRIPE_IDENTITY_WEBHOOK_SECRET"),
  STRIPE_WEBHOOK_SECRET: readEnvValue("STRIPE_WEBHOOK_SECRET"),
  STRIPE_PUBLISHABLE_KEY: readEnvValue("STRIPE_PUBLISHABLE_KEY"),
  STRIPE_VERAMI_MONTHLY_PRICE_ID: readEnvValue("STRIPE_VERAMI_MONTHLY_PRICE_ID"),
  STRIPE_API_VERSION: readEnvValue("STRIPE_API_VERSION") ?? "2023-10-16",
  PAYMENTS_PROVIDER: parsePaymentsProvider(readEnvValue("PAYMENTS_PROVIDER")),
  SELFIE_STORAGE_PROVIDER: readEnvValue("SELFIE_STORAGE_PROVIDER"),
  SELFIE_S3_BUCKET: readEnvValue("SELFIE_S3_BUCKET"),
  SELFIE_S3_REGION: readEnvValue("SELFIE_S3_REGION"),
  SELFIE_S3_ENDPOINT: readEnvValue("SELFIE_S3_ENDPOINT"),
  SELFIE_S3_ACCESS_KEY_ID: readEnvValue("SELFIE_S3_ACCESS_KEY_ID"),
  SELFIE_S3_SECRET_ACCESS_KEY: readEnvValue("SELFIE_S3_SECRET_ACCESS_KEY"),
  VERIFY_MODE: parseVerifyMode(readEnvValue("VERIFY_MODE")),
  ENABLE_IDENTITY: parseBoolean(readEnvValue("ENABLE_IDENTITY"), false),
  PAYPAL_CLIENT_ID: readEnvValue("PAYPAL_CLIENT_ID"),
  PAYPAL_CLIENT_SECRET: readEnvValue("PAYPAL_CLIENT_SECRET"),
  PAYPAL_WEBHOOK_ID: readEnvValue("PAYPAL_WEBHOOK_ID"),
  PAYPAL_ENV: readEnvValue("PAYPAL_ENV"),
  PAYPAL_BASE_URL: readEnvValue("PAYPAL_BASE_URL"),
  PAYPAL_PLAN_ID_VERAMI_MONTHLY: readEnvValue("PAYPAL_PLAN_ID_VERAMI_MONTHLY"),
  PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP: readEnvValue("PAYPAL_PLAN_ID_VERAMI_MEMBERSHIP"),
  PAYPAL_PLAN_ID_FOUNDING_VERIFIED: readEnvValue("PAYPAL_PLAN_ID_FOUNDING_VERIFIED"),
  PAYPAL_PLAN_ID_VERAMI_FOUNDING: readEnvValue("PAYPAL_PLAN_ID_VERAMI_FOUNDING"),
  PAYPAL_PLAN_ID_FOUNDING: readEnvValue("PAYPAL_PLAN_ID_FOUNDING"),
  PAYPAL_PLAN_ID_FOUNDING_MONTHLY: readEnvValue("PAYPAL_PLAN_ID_FOUNDING_MONTHLY"),
  PAYPAL_PLAN_ID: readEnvValue("PAYPAL_PLAN_ID"),
  PAYPAL_AUTO_CREATE_PLAN: readEnvValue("PAYPAL_AUTO_CREATE_PLAN"),
  FOUNDING_VERIFIED_SEAT_CAP: readEnvValue("FOUNDING_VERIFIED_SEAT_CAP"),
  FOUNDING_SEAT_CAP: readEnvValue("FOUNDING_SEAT_CAP"),
  APP_URL: readEnvValue("APP_URL"),
  PERSONA_API_KEY: readEnvValue("PERSONA_API_KEY"),
  PERSONA_INQUIRY_TEMPLATE_ID: readEnvValue("PERSONA_INQUIRY_TEMPLATE_ID"),
  TWILIO_ACCOUNT_SID: readEnvValue("TWILIO_ACCOUNT_SID"),
  TWILIO_AUTH_TOKEN: readEnvValue("TWILIO_AUTH_TOKEN"),
  TWILIO_VERIFY_SERVICE_SID: readEnvValue("TWILIO_VERIFY_SERVICE_SID"),
  SELFIE_BUCKET_URL: readEnvValue("SELFIE_BUCKET_URL"),
  SELFIE_BUCKET_REGION: readEnvValue("SELFIE_BUCKET_REGION"),
  SELFIE_BUCKET_ENDPOINT: readEnvValue("SELFIE_BUCKET_ENDPOINT"),
  SELFIE_BUCKET_ACCESS_KEY: readEnvValue("SELFIE_BUCKET_ACCESS_KEY"),
  SELFIE_BUCKET_SECRET_KEY: readEnvValue("SELFIE_BUCKET_SECRET_KEY"),
  SELFIE_CAPTURE_BASE_URL: readEnvValue("SELFIE_CAPTURE_BASE_URL"),
  TURNSTILE_SITE_KEY: readEnvValue("TURNSTILE_SITE_KEY"),
  TURNSTILE_SECRET_KEY: readEnvValue("TURNSTILE_SECRET_KEY"),
};

function isEmpty(value: unknown) {
  return value === undefined || value === null || (typeof value === "string" && value.length === 0);
}

export function getEnv<K extends BackendEnvKey>(key: K): NonNullable<BackendEnv[K]> {
  const value = runtimeEnv[key];
  if (isEmpty(value)) {
    if (process.env.NODE_ENV === "test") {
      if (key === "JWT_SECRET") {
        return "test-jwt-secret" as NonNullable<BackendEnv[K]>;
      }
      return `test-${String(key).toLowerCase()}` as NonNullable<BackendEnv[K]>;
    }
    throw new Error(`Missing required environment variable: ${String(key)}`);
  }
  return value as NonNullable<BackendEnv[K]>;
}

export function getOptionalEnv<K extends BackendEnvKey>(key: K): BackendEnv[K] | undefined {
  const value = runtimeEnv[key];
  if (isEmpty(value)) {
    return undefined;
  }
  return value as BackendEnv[K];
}

export function getRuntimeEnv(): BackendEnv {
  return runtimeEnv;
}
