import "dotenv/config";
import { randomBytes } from "node:crypto";
import { z } from "zod";

const runtimeEnv = process.env.NODE_ENV ?? "development";
const generatedSecrets = new Map<string, string>();
const warnedSecrets = new Set<string>();

function readConfiguredValue(name: string): string | null {
  const value = process.env[name];
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function readStableSecret(name: string): string {
  const configured = readConfiguredValue(name);
  if (configured) {
    return configured;
  }

  if (runtimeEnv === "production") {
    throw new Error(`${name} must be configured in production`);
  }

  const existing = generatedSecrets.get(name);
  if (existing) {
    return existing;
  }

  if (!warnedSecrets.has(name)) {
    warnedSecrets.add(name);
    console.warn(`[security] ${name} is not configured; using an ephemeral ${runtimeEnv} secret`);
  }

  const generated = randomBytes(32).toString("hex");
  generatedSecrets.set(name, generated);
  return generated;
}

const envInput = {
  ...process.env,
  JWT_SECRETS: process.env.JWT_SECRETS ?? readStableSecret("JWT_SECRETS"),
  TURN_STATIC_SECRET: process.env.TURN_STATIC_SECRET ?? readStableSecret("TURN_STATIC_SECRET"),
  RTC_SIGNALING_SECRET: process.env.RTC_SIGNALING_SECRET ?? readStableSecret("RTC_SIGNALING_SECRET"),
  REAUTH_SECRET: process.env.REAUTH_SECRET ?? readStableSecret("REAUTH_SECRET"),
  CSRF_SECRET: process.env.CSRF_SECRET ?? readStableSecret("CSRF_SECRET"),
  ENABLE_SWAGGER_UI: process.env.ENABLE_SWAGGER_UI ?? (runtimeEnv === "production" ? "false" : "true"),
};

const EnvSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PUBLIC_BASE_URL: z.string().url().default("http://localhost:4000"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://postgres:postgres@localhost:5432/verami"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  JWT_SECRETS: z
    .string()
    .transform((value) => value.split(",").map((secret) => secret.trim()).filter(Boolean)),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().optional(),
  ENABLE_SWAGGER_UI: z
    .string()
    .optional()
    .transform((value) => value === "1" || value === "true")
    .or(z.boolean())
    .default(true),
  STUN_URIS: z
    .string()
    .optional()
    .transform((value) =>
      (value ?? "stun:stun.l.google.com:19302")
        .split(",")
        .map((uri) => uri.trim())
        .filter(Boolean)
    ),
  TURN_URIS: z
    .string()
    .optional()
    .transform((value) =>
      (value ?? "turn:localhost:3478?transport=udp")
        .split(",")
        .map((uri) => uri.trim())
        .filter(Boolean)
    ),
  TURN_STATIC_SECRET: z.string(),
  TURN_CREDENTIAL_TTL: z.coerce.number().default(3600),
  RTC_SIGNALING_SECRET: z.string(),
  RTC_SIGNALING_URL: z.string().url().default("ws://localhost:4200/signaling"),
  MAX_CALL_DURATION_SECONDS: z.coerce.number().default(3600),
  TWILIO_ACCOUNT_SID: z.string().default("AC_TEST"),
  TWILIO_AUTH_TOKEN: z.string().default("twilio_test_token"),
  TWILIO_MESSAGING_SERVICE_SID: z.string().default("MG_TEST"),
  TWILIO_PROXY_SERVICE_SID: z.string().default("KS_TEST"),
  SENDGRID_API_KEY: z.string().optional(),
  SEGMENT_API_KEY: z.string().optional(),
  CRM_API_URL: z.string().url().optional(),
  CRM_API_TOKEN: z.string().optional(),
  DATA_WAREHOUSE_API_URL: z.string().url().optional(),
  DATA_WAREHOUSE_API_TOKEN: z.string().optional(),
  BILLING_PROVIDER: z.enum(["none", "stripe"]).default("none"),
  STRIPE_SECRET_KEY: z.string().optional(),
  SMS_MAX_PER_DAY: z.coerce.number().min(1).default(4),
  QUIET_HOURS_LOCAL: z.string().default("21:00-08:00"),
  APP_BRAND: z.string().default("Verami"),
  APP_SUPPORT_EMAIL: z.string().email().default("hello@verami.app"),
  RATE_LIMIT_AUTH_PER_MINUTE: z.coerce.number().min(1).default(60),
  RATE_LIMIT_VERIFICATION_PER_MINUTE: z.coerce.number().min(1).default(5),
  RATE_LIMIT_MESSAGING_PER_MINUTE: z.coerce.number().min(1).default(8),
  RATE_LIMIT_CALLS_PER_MINUTE: z.coerce.number().min(1).default(4),
  RECENT_REAUTH_MAX_AGE_SECONDS: z.coerce.number().min(60).default(600),
  REAUTH_SECRET: z.string().min(12),
  CSRF_SECRET: z.string().min(12),
  ACCOUNT_DELETION_GRACE_PERIOD_HOURS: z.coerce.number().min(0).default(336),
  ACCOUNT_DELETION_KILL_SWITCH: z.string().optional(),
  ACCOUNT_DELETION_FORCE_TOKEN: z.string().optional(),
  ACCOUNT_DELETION_FORCE_IPS: z
    .string()
    .optional()
    .transform((value) => value ?? "")
    .transform((value) => value.split(",").map((ip) => ip.trim()).filter(Boolean)),
  ADMIN_API_TOKEN: z.string().optional(),
  ADMIN_IP_ALLOWLIST: z
    .string()
    .optional()
    .transform((value) => value ?? "")
    .transform((value) => value.split(",").map((ip) => ip.trim()).filter(Boolean)),
  DATA_EXPORT_TTL_HOURS: z.coerce.number().min(1).default(72),
  DATA_EXPORT_RATE_LIMIT_PER_DAY: z.coerce.number().min(1).default(1),
  PROXY_SESSION_TTL_MINUTES: z.coerce.number().default(720),
  AI_ONLY_IDV_ALLOWED_REGIONS: z
    .string()
    .optional()
    .transform((value) => (value ?? "US,CA"))
    .transform((value) => value.split(",").map((code) => code.trim().toUpperCase()).filter(Boolean)),
  IDV_HUMAN_REVIEW_LOCALES: z
    .string()
    .optional()
    .transform((value) => value ?? "")
    .transform((value) => value.split(",").map((code) => code.trim().toUpperCase()).filter(Boolean)),
  IDV_DOC_THRESHOLD: z.coerce.number().default(0.92),
  IDV_FACE_THRESHOLD: z.coerce.number().default(0.85),
  IDV_LIVENESS_THRESHOLD: z.coerce.number().default(0.9),
  IDV_MAX_RETRIES: z.coerce.number().default(3),
  IDV_CAPTURE_TTL_HOURS: z.coerce.number().default(72),
  IDV_FALSE_ACCEPT_GUARD: z.coerce.number().default(0.02),
  MODERATION_TOXICITY_THRESHOLD: z.coerce.number().min(0).max(1).default(0.7),
  MODERATION_NUDGE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.3),
  RISK_SCORE_WARNING_THRESHOLD: z.coerce.number().min(0).max(1).default(0.6),
  RISK_SCORE_RESTRICT_THRESHOLD: z.coerce.number().min(0).max(1).default(0.85),
  SLO_TARGET: z.coerce.number().min(0.9).max(0.999).default(0.995)
});

export const env = EnvSchema.parse(envInput);
