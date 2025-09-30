import { API } from "../api/http";

export const EMAIL_COOLDOWN_MS = 2 * 60 * 1000;

const API_BASE = API && API.trim().length > 0 ? API.trim() : "";

function buildApiUrl(path: string): string {
  if (/^https?:/i.test(path)) {
    return path;
  }
  return API_BASE ? `${API_BASE}${path}` : path;
}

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

let cachedCsrfToken: string | null | undefined;

async function loadCsrfToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && cachedCsrfToken !== undefined) {
    return cachedCsrfToken;
  }

  try {
    const response = await fetch(buildApiUrl("/v1/csrf-token"), {
      credentials: "include",
    });
    if (!response.ok) {
      cachedCsrfToken = null;
      return null;
    }

    const data = (await response.json()) as {
      ok?: boolean;
      csrfEnabled?: boolean;
      csrfToken?: string | null;
    };

    if (data?.csrfEnabled === false) {
      cachedCsrfToken = null;
      return null;
    }

    cachedCsrfToken = typeof data?.csrfToken === "string" && data.csrfToken.length > 0 ? data.csrfToken : null;
    return cachedCsrfToken;
  } catch (error) {
    console.error("Failed to fetch CSRF token", error);
    cachedCsrfToken = null;
    return null;
  }
}

async function postEmailVerification(path: string, email: string): Promise<EmailVerificationResult> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = await loadCsrfToken();
  if (token) {
    headers["X-CSRF-Token"] = token;
  }

  const url = buildApiUrl(path);

  let response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ email }),
    credentials: "include",
  });

  if (response.status === 403) {
    const retryToken = await loadCsrfToken(true);
    if (retryToken) {
      headers["X-CSRF-Token"] = retryToken;
      response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ email }),
        credentials: "include",
      });
    }
  }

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
