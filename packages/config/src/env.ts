import { z } from 'zod';

type InputEnv = Record<string, string | undefined>;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().url().optional(),
  OPENAI_API_KEY: z.string().min(1, 'OPENAI_API_KEY is required').optional(),
  OPENAI_MODEL: z.string().default('gpt-5.2'),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PRICE_MONTHLY: z.string().optional(),
  STRIPE_VERAMI_MONTHLY_PRICE_ID: z.string().optional(),
  STAKE_DEFAULT_CENTS: z.coerce.number().int().positive().default(500),
  PILOT_CITY: z.string().default('Texas'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  OTP_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(5),
});

export type Env = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(public issues: z.ZodIssue[]) {
    super('Environment validation failed');
  }
}

export function loadEnv(rawEnv: InputEnv = process.env): Env {
  const cleaned: InputEnv = {};
  for (const [key, value] of Object.entries(rawEnv)) {
    cleaned[key] = typeof value === 'string' ? value.trim() : value;
    // An explicitly blank key disables provider calls, including hermetic tests.
    if (key === 'OPENAI_API_KEY' && cleaned[key] === '') cleaned[key] = undefined;
  }

  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    throw new EnvValidationError(result.error.issues);
  }
  return result.data;
}

export const env = loadEnv();

export function redactEnvValues(input: InputEnv): Record<string, string | undefined> {
  const sensitiveKeys = ['OPENAI_API_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'];
  const output: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(input)) {
    if (sensitiveKeys.includes(key) && typeof value === 'string') {
      output[key] = value.length <= 4 ? '****' : `${value.slice(0, 2)}****${value.slice(-2)}`;
    } else {
      output[key] = value;
    }
  }
  return output;
}
