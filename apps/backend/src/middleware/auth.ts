import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";

import { getOptionalEnv } from "../shared/env.js";
import { prisma } from "../db/prisma";
import { AppError, asyncHandler } from "./errors";
import { notifyNewAccountSignup } from "../services/signupNotification";
import { hashDeletedIdentity, tokenWasIssuedAfterDeletion } from "../services/deletedIdentity";

export type AuthUser = {
  id: string;
  roles?: string[];
  nativeSessionId?: string;
  tokenExpiresAt?: number;
};

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
}

const allowDevImpersonation =
  (process.env.NODE_ENV !== "production" && getOptionalEnv("ALLOW_DEV_IMPERSONATION") === "true") ||
  false;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BEARER_PROVISIONING_MAX_AGE_SECONDS = 5 * 60;
const BEARER_PROVISIONING_CLOCK_SKEW_SECONDS = 60;

const isFreshProvisioningToken = (issuedAtSeconds?: number | null): boolean => {
  if (typeof issuedAtSeconds !== "number" || !Number.isFinite(issuedAtSeconds)) {
    return false;
  }
  const ageSeconds = Date.now() / 1000 - issuedAtSeconds;
  return (
    ageSeconds >= -BEARER_PROVISIONING_CLOCK_SKEW_SECONDS &&
    ageSeconds <= BEARER_PROVISIONING_MAX_AGE_SECONDS
  );
};

const isEmail = (value: string | null | undefined): value is string => {
  if (!value) return false;
  return /^\S+@\S+\.\S+$/.test(value);
};

const normalizeEmail = (value: string | null | undefined): string | null => {
  if (!isEmail(value)) return null;
  return value.trim().toLowerCase();
};

const parseAdminEmails = (value: string | undefined): Set<string> => {
  if (!value) return new Set();
  return new Set(
    value
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0),
  );
};

const adminEmailSet = new Set<string>([
  ...parseAdminEmails(process.env.ADMIN_EMAILS),
  ...parseAdminEmails(process.env.ADMIN_EMAIL),
]);

const resolveUserId = async (
  subject: string,
  emailClaim?: string | null,
  issuedAtSeconds?: number | null,
): Promise<string | null> => {
  const tokenPredatesCompletedDeletion = async (email: string): Promise<boolean> => {
    const completedDeletion = await prisma.accountDeletionRequest.findFirst({
      where: {
        status: "completed",
        metadata: {
          path: ["deletedIdentityHash"],
          equals: hashDeletedIdentity(email),
        },
      },
      orderBy: { completedAt: "desc" },
      select: { completedAt: true },
    });
    return Boolean(
      completedDeletion &&
        !tokenWasIssuedAfterDeletion(issuedAtSeconds, completedDeletion.completedAt),
    );
  };

  if (UUID_PATTERN.test(subject)) {
    const existing = await prisma.user.findUnique({
      where: { id: subject },
      select: { id: true },
    });
    return existing?.id ?? null;
  }

  const email = normalizeEmail(emailClaim) ?? normalizeEmail(subject);
  if (!email) {
    const existing = await prisma.user.findUnique({
      where: { id: subject },
      select: { id: true },
    });
    return existing?.id ?? null;
  }

  if (await tokenPredatesCompletedDeletion(email)) {
    return null;
  }
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    return existing.id;
  }

  // Account creation is limited to the immediate sign-in exchange. A long-lived
  // bearer must never become an implicit recovery credential after deletion.
  if (!isFreshProvisioningToken(issuedAtSeconds)) {
    return null;
  }

  const created = await prisma.user.create({
    data: {
      email,
      verified: true,
      verifiedAt: new Date(),
    },
    select: { id: true },
  });
  void notifyNewAccountSignup({
    email,
    userId: created.id,
    source: "bearer_auth",
  });
  return created.id;
};

const resolveSecrets = (): string[] => {
  const primarySecret = getOptionalEnv("JWT_SECRET");
  const fallbackSecret = process.env.JWT_ACCESS_SECRET;
  let secrets = [primarySecret, fallbackSecret].filter(
    (value): value is string => typeof value === "string" && value.trim().length > 0,
  );

  if (!secrets.length) {
    if (process.env.NODE_ENV === "test") {
      secrets = ["test-jwt-secret"];
    } else {
      throw new Error("Missing required environment variable: JWT_SECRET or JWT_ACCESS_SECRET");
    }
  }
  return secrets;
};

const verifyBearerToken = async (token: string, secrets: string[]): Promise<AuthUser | null> => {
  let payload: jwt.JwtPayload | string | null = null;
  let lastError: unknown = null;
  for (const secret of secrets) {
    try {
      payload = jwt.verify(token, secret) as jwt.JwtPayload | string;
      break;
    } catch (error) {
      lastError = error;
    }
  }

  if (!payload) {
    throw lastError ?? new Error("token_verification_failed");
  }

  const subject = typeof payload === "string" ? null : payload.sub;
  if (!subject || typeof subject !== "string") {
    return null;
  }
  const roles = typeof payload === "string" ? [] : (payload.roles as string[] | undefined);
  const emailClaim = typeof payload === "string" ? null : (payload.email as string | undefined);
  const issuedAt = typeof payload === "string" ? null : payload.iat;
  const userId = await resolveUserId(subject, emailClaim, issuedAt);
  if (!userId) {
    return null;
  }
  if (typeof payload !== "string" && (payload.tokenUse === "native-access" || payload.nativeSessionId !== undefined)) {
    if (process.env.NATIVE_AUTH_ENABLED !== "true" || payload.tokenUse !== "native-access" ||
        typeof payload.nativeSessionId !== "string" || !UUID_PATTERN.test(payload.nativeSessionId) ||
        payload.iss !== "verami" || payload.aud !== "verami-ios") return null;
    const nativeSession = await prisma.nativeSession.findUnique({ where: { id: payload.nativeSessionId } });
    if (!nativeSession || nativeSession.userId !== userId || nativeSession.revokedAt || nativeSession.expiresAt <= new Date()) return null;
  }
  const normalizedEmail = normalizeEmail(emailClaim) ?? normalizeEmail(subject);
  let resolvedRoles = roles ?? [];
  if (normalizedEmail && adminEmailSet.has(normalizedEmail)) {
    resolvedRoles = Array.from(new Set([...resolvedRoles, "admin"]));
  }
  return { id: userId, roles: resolvedRoles,
    ...(typeof payload !== "string" && typeof payload.nativeSessionId === "string" ? { nativeSessionId: payload.nativeSessionId } : {}),
    ...(typeof payload !== "string" && typeof payload.exp === "number" ? { tokenExpiresAt: payload.exp } : {}),
  };
};

export function authMiddleware() {
  const secrets = resolveSecrets();
  return asyncHandler(async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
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
      return next(new AppError(401, "UNAUTHORIZED", "Unauthorized"));
    }

    try {
      const user = await verifyBearerToken(bearerToken, secrets);
      if (!user) {
        return next(new AppError(401, "UNAUTHORIZED", "Unauthorized"));
      }
      req.user = user;
      next();
    } catch (error: any) {
      console.warn("[auth] token verification failed", error?.message || error);
      return next(new AppError(401, "UNAUTHORIZED", "Unauthorized"));
    }
  });
}

export function optionalAuthMiddleware() {
  const secrets = resolveSecrets();
  return asyncHandler(async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    const bearerToken = typeof authHeader === "string" && authHeader.startsWith("Bearer ")
      ? authHeader.slice("Bearer ".length).trim()
      : null;

    if (!bearerToken) {
      next();
      return;
    }

    try {
      const user = await verifyBearerToken(bearerToken, secrets);
      if (user) {
        req.user = user;
      }
    } catch (error: any) {
      console.warn("[auth] optional token verification failed", error?.message || error);
    }
    next();
  });
}
