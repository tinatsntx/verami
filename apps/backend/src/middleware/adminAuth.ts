import { Request, Response, NextFunction } from "express";

import { AuthUser } from "./auth";

const adminUser = process.env.ADMIN_USER;
const adminPass = process.env.ADMIN_PASS;
const allowDevBasic =
  process.env.NODE_ENV !== "production" &&
  process.env.ALLOW_DEV_ADMIN_BASIC === "true" &&
  !!adminUser &&
  !!adminPass;

function hasAdminClaim(user?: AuthUser | null): boolean {
  if (!user) return false;
  if ((user as any).admin === true) return true;
  if (Array.isArray(user.roles) && user.roles.includes("admin")) return true;
  return false;
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const user = req.user as AuthUser | undefined;

  if (allowDevBasic && !user) {
    const header = req.headers.authorization;
    if (header && header.startsWith("Basic ")) {
      const [, base64] = header.split(" ");
      try {
        const [u, p] = Buffer.from(base64, "base64").toString("utf8").split(":");
        if (u === adminUser && p === adminPass) {
          (req as any).adminUser = u;
          return next();
        }
      } catch {
        // ignore and fall through
      }
    }
  }

  if (!user) {
    return res.status(401).json({ error: "admin_auth_required" });
  }
  if (!hasAdminClaim(user)) {
    return res.status(403).json({ error: "admin_forbidden" });
  }

  (req as any).adminUser = user.id;
  next();
}
