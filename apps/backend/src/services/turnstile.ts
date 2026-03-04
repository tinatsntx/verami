import { getOptionalEnv } from "../shared/env.js";

const TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type TurnstileFailureReason = "missing_token" | "verification_failed" | "service_unavailable";

export type TurnstileVerificationResult = {
  enabled: boolean;
  success: boolean;
  reason: TurnstileFailureReason | null;
  errorCodes: string[];
};

function getSecret(): string {
  return getOptionalEnv("TURNSTILE_SECRET_KEY")?.trim() ?? "";
}

export function isTurnstileEnabled(): boolean {
  return getSecret().length > 0;
}

export async function verifyTurnstileToken(token: string | null | undefined, remoteIp?: string): Promise<TurnstileVerificationResult> {
  const secret = getSecret();
  if (!secret) {
    return {
      enabled: false,
      success: true,
      reason: null,
      errorCodes: [],
    };
  }

  const normalizedToken = typeof token === "string" ? token.trim() : "";
  if (!normalizedToken) {
    return {
      enabled: true,
      success: false,
      reason: "missing_token",
      errorCodes: ["missing-input-response"],
    };
  }

  const body = new URLSearchParams({
    secret,
    response: normalizedToken,
  });
  if (typeof remoteIp === "string" && remoteIp.trim().length) {
    body.set("remoteip", remoteIp.trim());
  }

  let response: Response;
  try {
    response = await fetch(TURNSTILE_VERIFY_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });
  } catch {
    return {
      enabled: true,
      success: false,
      reason: "service_unavailable",
      errorCodes: ["request_failed"],
    };
  }

  if (!response.ok) {
    return {
      enabled: true,
      success: false,
      reason: "service_unavailable",
      errorCodes: [`http_${response.status}`],
    };
  }

  const payload = (await response.json().catch(() => null)) as
    | { success?: unknown; ["error-codes"]?: unknown }
    | null;

  const success = payload?.success === true;
  const errorCodes = Array.isArray(payload?.["error-codes"])
    ? payload!["error-codes"].filter((entry): entry is string => typeof entry === "string")
    : [];

  if (success) {
    return {
      enabled: true,
      success: true,
      reason: null,
      errorCodes,
    };
  }

  return {
    enabled: true,
    success: false,
    reason: errorCodes.includes("missing-input-response") ? "missing_token" : "verification_failed",
    errorCodes,
  };
}

