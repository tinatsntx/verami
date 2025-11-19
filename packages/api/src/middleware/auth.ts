import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { ensureSessionActive } from "../services/sessionRegistry";

declare module "express-serve-static-core" {
  interface Request {
    user?: {
      sub: string;
      email?: string;
      [key: string]: unknown;
    };
  }
}

function verifyWithSecrets(token: string) {
  let decoded: jwt.JwtPayload | string | null = null;
  for (const secret of env.JWT_SECRETS) {
    try {
      decoded = jwt.verify(token, secret);
      break;
    } catch (error) {
      // try the next secret
    }
  }
  return typeof decoded === "object" ? decoded : null;
}

type AuthBucket = {
  count: number;
  reset: number;
};

const authBuckets = new Map<string, AuthBucket>();

function enforceAuthRateLimit(identifier: string) {
  const now = Date.now();
  const windowMs = 60_000;
  const limit = env.RATE_LIMIT_AUTH_PER_MINUTE;
  const bucket = authBuckets.get(identifier);
  if (!bucket || bucket.reset < now) {
    authBuckets.set(identifier, { count: 1, reset: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) {
    return false;
  }
  bucket.count += 1;
  return true;
}

export function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const identifier = req.ip ?? "unknown";
  if (!enforceAuthRateLimit(identifier)) {
    res.status(429).json({ error: "RATE_LIMITED_AUTH", scope: "auth" });
    return;
  }

  const header = req.headers.authorization;
  if (!header) {
    res.status(401).json({ error: "Missing Authorization header" });
    return;
  }

  const [, token] = header.split(" ");
  if (!token) {
    res.status(401).json({ error: "Malformed Authorization header" });
    return;
  }

  const decoded = verifyWithSecrets(token);
  if (!decoded || !decoded.sub) {
    res.status(401).json({ error: "Invalid token" });
    return;
  }

  ensureSessionActive(decoded.sub as string)
    .then(() => {
      req.user = {
        sub: decoded.sub as string,
        email: decoded.email as string | undefined
      };
      next();
    })
    .catch((error) => {
      if (error?.message === "SESSION_REVOKED") {
        res.status(401).json({ error: "SESSION_REVOKED" });
        return;
      }
      next(error);
    });
}
