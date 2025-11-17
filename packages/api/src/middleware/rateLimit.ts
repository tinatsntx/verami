import { NextFunction, Request, Response } from "express";

type Options = {
  limit: number;
  windowMs: number;
  name: string;
};

type Bucket = {
  count: number;
  reset: number;
};

export function rateLimit(options: Options) {
  const buckets = new Map<string, Bucket>();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.user?.sub ?? req.ip ?? "anonymous";
    const now = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || bucket.reset < now) {
      buckets.set(key, { count: 1, reset: now + options.windowMs });
      next();
      return;
    }
    if (bucket.count >= options.limit) {
      res.status(429).json({ error: "RATE_LIMITED", scope: options.name, resetAt: bucket.reset });
      return;
    }
    bucket.count += 1;
    next();
  };
}
