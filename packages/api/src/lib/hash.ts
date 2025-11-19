import crypto from "node:crypto";

export function hmac(secret: string, payload: string) {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

export function sha256(payload: string) {
  return crypto.createHash("sha256").update(payload).digest("hex");
}
