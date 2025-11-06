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
    .default(true)
});

export const env = EnvSchema.parse(process.env);
