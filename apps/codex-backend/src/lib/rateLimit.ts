// file: src/lib/rateLimit.ts
import rateLimit from 'express-rate-limit';
import type { Request } from 'express';

type RateLimitOptions = {
  windowMs: number;
  max: number;
  message?: string;
  keyGenerator?: (req: Request) => string;
};

export const createRateLimiter = (opts: RateLimitOptions) =>
  rateLimit({
    windowMs: opts.windowMs,
    max: opts.max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: opts.keyGenerator,
    message: opts.message ?? 'Too many requests, please try again later.'
  });
