import { NextFunction, Request, Response } from "express";
import { verifyRecentReauth } from "../lib/reauth";

export function requireRecentReauth(req: Request, res: Response, next: NextFunction) {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: "UNAUTHENTICATED" });
    return;
  }
  const timestamp = req.header("x-session-reauth");
  const signature = req.header("x-session-reauth-signature");
  if (!verifyRecentReauth(user.sub, timestamp, signature)) {
    res.status(428).json({ error: "RECENT_REAUTH_REQUIRED" });
    return;
  }
  next();
}
