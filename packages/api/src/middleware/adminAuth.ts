import { NextFunction, Request, Response } from "express";
import { env } from "../config/env";

function normalizeIp(ip?: string | null) {
  if (!ip) return "";
  return ip.replace(/^::ffff:/, "");
}

export function adminAuthMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!env.ADMIN_API_TOKEN) {
    res.status(501).json({ error: "ADMIN_API_NOT_CONFIGURED" });
    return;
  }
  const token = req.header("x-admin-token");
  if (token !== env.ADMIN_API_TOKEN) {
    res.status(403).json({ error: "FORBIDDEN" });
    return;
  }
  if (env.ADMIN_IP_ALLOWLIST.length) {
    const ip = normalizeIp(req.ip);
    if (!env.ADMIN_IP_ALLOWLIST.includes(ip)) {
      res.status(403).json({ error: "FORBIDDEN" });
      return;
    }
  }
  next();
}
