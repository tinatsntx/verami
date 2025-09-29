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

let cachedCsrfToken: string | null | undefined;
let csrfTokenPromise: Promise<string | null> | null = null;

async function fetchCsrfToken(): Promise<string | null> {
  try {
    const response = await fetch("/v1/csrf-token", { credentials: "include" });
    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as {
      ok?: boolean;
      csrfEnabled?: boolean;
      csrfToken?: string | null;
    };

    if (data?.csrfEnabled === false) {
      return null;
    }

    const token = typeof data?.csrfToken === "string" && data.csrfToken.length > 0 ? data.csrfToken : null;
    return token;
  } catch (error) {
    console.error("Failed to fetch CSRF token", error);
    return null;
  }
}

async function ensureCsrfToken(): Promise<string | null> {
  if (cachedCsrfToken !== undefined) {
    return cachedCsrfToken;
  }

  if (!csrfTokenPromise) {
    csrfTokenPromise = (async () => {
      const token = await fetchCsrfToken();
      cachedCsrfToken = token ?? null;
      return cachedCsrfToken;
    })();

    csrfTokenPromise.finally(() => {
      csrfTokenPromise = null;
    });
  }

  return csrfTokenPromise;
}

async function postEmailVerification(path: string, email: string): Promise<EmailVerificationResult> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const csrfToken = await ensureCsrfToken();
  if (csrfToken) {
    headers["X-CSRF-Token"] = csrfToken;
  }

  let response = await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify({ email }),
    credentials: "include",
  });

  if (response.status === 403) {
    cachedCsrfToken = undefined;
    const retryToken = await ensureCsrfToken();
    if (retryToken) {
      headers["X-CSRF-Token"] = retryToken;
      response = await fetch(path, {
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
