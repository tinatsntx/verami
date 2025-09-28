export const EMAIL_COOLDOWN_MS = 2 * 60 * 1000;

type EmailVerificationSuccess = {
  ok: true;
  alreadyVerified?: boolean;
};

type EmailVerificationCooldown = {
  ok: false;
  cooldownMs: number;
};

type EmailVerificationResult = EmailVerificationSuccess | EmailVerificationCooldown;

type ErrorCode = "invalid_email" | "not_found" | "send_failed";

class EmailVerificationError extends Error {
  public readonly code: ErrorCode;

  constructor(code: ErrorCode) {
    super(code);
    this.name = "EmailVerificationError";
    this.code = code;
  }
}

async function postEmailVerification(path: string, email: string): Promise<EmailVerificationResult> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });

  let data: any = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (response.ok) {
    return { ok: true, alreadyVerified: Boolean(data?.alreadyVerified) };
  }

  if (response.status === 429) {
    const retryInMs = typeof data?.retryInMs === "number" ? data.retryInMs : EMAIL_COOLDOWN_MS;
    return { ok: false, cooldownMs: retryInMs };
  }

  if (response.status === 404) {
    throw new EmailVerificationError("not_found");
  }

  if (response.status === 400) {
    throw new EmailVerificationError("invalid_email");
  }

  throw new EmailVerificationError("send_failed");
}

export async function requestEmailVerification(email: string) {
  return postEmailVerification("/api/auth/request-email", email);
}

export async function resendEmailVerification(email: string) {
  return postEmailVerification("/api/auth/resend-email", email);
}

export { EmailVerificationError };
export type { EmailVerificationResult };
