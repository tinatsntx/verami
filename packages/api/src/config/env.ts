import "dotenv/config";
import { z } from "zod";

const EnvSchema = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://postgres:postgres@localhost:5432/verami"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  JWT_SECRETS: z
    .string()
    .default("changeme")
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
  TURN_STATIC_SECRET: z.string().default("dev-turn-secret"),
  TURN_CREDENTIAL_TTL: z.coerce.number().default(3600),
  RTC_SIGNALING_SECRET: z.string().default("rtc-signaling-secret"),
  RTC_SIGNALING_URL: z.string().url().default("ws://localhost:4200/signaling"),
  MAX_CALL_DURATION_SECONDS: z.coerce.number().default(3600)
});

export const env = EnvSchema.parse(process.env);
