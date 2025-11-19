import { NextFunction, Request, Response } from "express";
import { verifyCsrfToken } from "../lib/csrf";

export function requireCsrf(req: Request, res: Response, next: NextFunction) {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: "UNAUTHENTICATED" });
    return;
  }
  const token = req.header("x-csrf-token");
  const signature = req.header("x-csrf-signature");
  if (!verifyCsrfToken(user.sub, token ?? undefined, signature ?? undefined)) {
    res.status(403).json({ error: "CSRF_CHECK_FAILED" });
    return;
  }
  next();
}
