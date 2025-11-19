import { authenticator } from "otplib";

export function verifyTotp(secret: string | null | undefined, token?: string | null) {
  if (!secret) return true;
  if (!token) return false;
  try {
    return authenticator.check(token, secret);
  } catch {
    return false;
  }
}
