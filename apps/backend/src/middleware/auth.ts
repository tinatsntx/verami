import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";

import { getEnv, getOptionalEnv } from "../shared/env.js";

export type AuthUser = {
  id: string;
  roles?: string[];
};

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
}

const allowDevImpersonation =
  (process.env.NODE_ENV !== "production" && getOptionalEnv("ALLOW_DEV_IMPERSONATION") === "true") ||
  false;

export function authMiddleware() {
  const secret = getEnv("JWT_SECRET");

  return (req: Request, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    const bearerToken = typeof authHeader === "string" && authHeader.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length).trim()
      : null;

    if (allowDevImpersonation && !bearerToken) {
      const spoofId = typeof req.headers["x-user-id"] === "string" ? req.headers["x-user-id"].trim() : "";
      if (spoofId.length) {
        req.user = { id: spoofId };
        return next();
      }
    }

    if (!bearerToken) {
      res.status(401).json({ ok: false, error: "unauthorized" });
      return;
    }

    try {
      const payload = jwt.verify(bearerToken, secret) as jwt.JwtPayload | string;
      const subject = typeof payload === "string" ? null : payload.sub;
      if (!subject || typeof subject !== "string") {
        res.status(401).json({ ok: false, error: "unauthorized" });
        return;
      }
      const roles = typeof payload === "string" ? [] : (payload.roles as string[] | undefined);
      req.user = { id: subject, roles };
      next();
    } catch (error: any) {
      console.warn("[auth] token verification failed", error?.message || error);
      res.status(401).json({ ok: false, error: "unauthorized" });
    }
  };
}
