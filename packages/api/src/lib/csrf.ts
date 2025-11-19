import crypto from "node:crypto";
import { env } from "../config/env";
import { hmac } from "./hash";

export function verifyCsrfToken(userId: string, token?: string, signature?: string) {
  if (!userId || !token || !signature) {
    return false;
  }
  const expected = hmac(env.CSRF_SECRET, `${userId}:${token}`);
  const bufExpected = Buffer.from(expected);
  const bufSig = Buffer.from(signature);
  if (bufExpected.length !== bufSig.length) return false;
  try {
    return crypto.timingSafeEqual(bufExpected, bufSig);
  } catch {
    return false;
  }
}

export function issueCsrfToken(userId: string, nonce: string) {
  return {
    token: nonce,
    signature: hmac(env.CSRF_SECRET, `${userId}:${nonce}`)
  };
}
