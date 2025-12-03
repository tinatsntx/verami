import { Request, Response, NextFunction } from "express";

const ADMIN_USER = process.env.ADMIN_USER;
const ADMIN_PASS = process.env.ADMIN_PASS;

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!ADMIN_USER || !ADMIN_PASS) {
    return res.status(503).json({ error: "admin_auth_not_configured" });
  }

  const header = req.headers.authorization;
  if (!header || !header.startsWith("Basic ")) {
    res.setHeader("WWW-Authenticate", 'Basic realm="admin"');
    return res.status(401).json({ error: "admin_auth_required" });
  }

  const [, base64] = header.split(" ");
  try {
    const [user, pass] = Buffer.from(base64, "base64").toString("utf8").split(":");
    if (user === ADMIN_USER && pass === ADMIN_PASS) {
      (req as any).adminUser = user;
      return next();
    }
  } catch {
    // fallthrough to unauthorized
  }

  res.setHeader("WWW-Authenticate", 'Basic realm="admin"');
  return res.status(401).json({ error: "admin_auth_invalid" });
}
