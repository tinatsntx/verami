// file: src/config/env.ts
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const isValidUrl = (value: string) => {
  try {
    new URL(value);
    return true;
  } catch (error) {
    return false;
  }
};

const frontendUrlSchema = z
  .string()
  .min(1)
  .refine((value) => {
    const parts = value
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (!parts.length) {
      return false;
    }
    return parts.every(isValidUrl);
  }, { message: 'FRONTEND_URL must be one or more comma-separated URLs' });

const envSchema = z.object({
  DATABASE_URL: z.string().url(),
  APP_URL: z.string().url(),
  FRONTEND_URL: frontendUrlSchema,
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(32),
  SMTP_URL: z.string().min(3),
  EMAIL_FROM: z.string().min(3),
  SESSION_TTL_DAYS: z.coerce.number().default(30),
  ACCESS_TOKEN_TTL_MINUTES: z.coerce.number().default(15),
  SENDGRID_API_KEY: z.string().optional(),
  SENDGRID_FROM: z.string().optional(),
  VERIFY_BASE_URL: z.string().url().optional(),
  PHONE_VERIFICATION_PROVIDER: z.string().optional(),
  PHONE_VERIFICATION_MOCK_CODE: z.string().optional(),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_VERIFY_SERVICE_SID: z.string().optional(),
  TURNSTILE_SITE_KEY: z.string().optional(),
  TURNSTILE_SECRET_KEY: z.string().optional()
});

export type AppEnv = z.infer<typeof envSchema>;

export const env: AppEnv = envSchema.parse(process.env);
