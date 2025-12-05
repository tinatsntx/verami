import crypto from "node:crypto";
import { env } from "../config/env";

export function verifyRecentReauth(userId: string, timestampHeader?: string, signature?: string) {
  if (!userId || !timestampHeader || !signature) {
    return false;
  }
  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp)) {
    return false;
  }
  const ageMs = Date.now() - timestamp;
  if (ageMs >= env.RECENT_REAUTH_MAX_AGE_SECONDS * 1000) {
    return false;
  }
  const expected = crypto.createHmac("sha256", env.REAUTH_SECRET).update(`${userId}:${timestamp}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function issueReauthProof(userId: string, timestamp: number) {
  const signature = crypto.createHmac("sha256", env.REAUTH_SECRET).update(`${userId}:${timestamp}`).digest("hex");
  return { timestamp, signature };
}
