export type AuthSession = {
  user?: {
    id?: string;
    name?: string | null;
    email?: string | null;
    image?: string | null;
  };
  expires?: string;
  backendToken?: string;
};

export type AuthProvider = {
  id: string;
  name: string;
  type?: string;
  signinUrl?: string;
  callbackUrl?: string;
};

export type AuthProviders = Record<string, AuthProvider>;

type CsrfResponse = {
  csrfToken?: string;
};

type SignInResponse = {
  url?: string;
  error?: string;
};

type SignOutResponse = {
  url?: string;
};

export type SignInOptions = {
  email?: string;
  redirect?: boolean;
};

const BACKEND_TOKEN_STORAGE_KEY = "verami:backend-token";
const SESSION_REQUEST_TIMEOUT_MS = 10_000;
const DEV_AUTH_ENABLED = import.meta.env.VITE_DEV_AUTH_ENABLED === "true";

const fetchJson = async <T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> => {
  const response = await fetch(input, {
    credentials: "include",
    ...init,
  });

  if (!response.ok) {
    throw new Error(`Request failed (${response.status}).`);
  }

  return (await response.json()) as T;
};

const setBackendToken = (token: string | null | undefined) => {
  if (typeof window === "undefined") return;
  if (!token) {
    window.sessionStorage.removeItem(BACKEND_TOKEN_STORAGE_KEY);
    return;
  }
  window.sessionStorage.setItem(BACKEND_TOKEN_STORAGE_KEY, token);
};

export const getBackendToken = (): string | null => {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(BACKEND_TOKEN_STORAGE_KEY);
};

export const clearBackendToken = (): void => {
  setBackendToken(null);
};

export const getCsrfToken = async (): Promise<string> => {
  const data = await fetchJson<CsrfResponse>("/api/auth/csrf");
  if (!data?.csrfToken) {
    throw new Error("Missing CSRF token.");
  }
  return data.csrfToken;
};

export const getProviders = async (): Promise<AuthProviders> => {
  return fetchJson<AuthProviders>("/api/auth/providers");
};

const getDevSession = async (): Promise<AuthSession | null> => {
  if (!DEV_AUTH_ENABLED) {
    return null;
  }
  const data = await fetchJson<AuthSession | Record<string, never>>("/api/dev-auth/session", {
    cache: "no-store",
  });
  if (!data || Object.keys(data).length === 0) {
    return null;
  }
  const session = data as AuthSession;
  if (session.backendToken) {
    setBackendToken(session.backendToken);
  }
  return session;
};

export const getSession = async (): Promise<AuthSession | null> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SESSION_REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch("/api/auth/session", {
      credentials: "include",
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error(`Session request timed out (${SESSION_REQUEST_TIMEOUT_MS}ms).`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    throw new Error(`Request failed (${response.status}).`);
  }
  const data = (await response.json()) as AuthSession | null;
  if (!data || Object.keys(data).length === 0) {
    const devSession = await getDevSession();
    if (devSession) {
      return devSession;
    }
    setBackendToken(null);
    return null;
  }
  if (data.backendToken) {
    setBackendToken(data.backendToken);
  }
  return data;
};

export const ensureBackendToken = async (): Promise<string | null> => {
  const cached = getBackendToken();
  if (cached) {
    return cached;
  }
  try {
    const session = await getSession();
    return session?.backendToken ?? null;
  } catch {
    return null;
  }
};

export const signIn = async (
  providerId: string,
  callbackUrl: string,
  options?: SignInOptions,
): Promise<string | void> => {
  const csrfToken = await getCsrfToken();
  const body = new URLSearchParams({
    csrfToken,
    callbackUrl,
    json: "true",
  });
  if (options?.email) {
    body.set("email", options.email);
  }

  const response = await fetch(`/api/auth/signin/${providerId}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Auth-Return-Redirect": "1",
    },
    body,
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error(`Sign in failed (${response.status}).`);
  }

  const data = (await response.json()) as SignInResponse;
  if (data?.url) {
    if (options?.redirect === false) {
      return data.url;
    }
    window.location.href = data.url;
    return;
  }

  throw new Error(data?.error ?? "Sign in failed.");
};

export const devSignIn = async (email?: string): Promise<AuthSession> => {
  if (!DEV_AUTH_ENABLED) {
    throw new Error("Dev auth is not enabled.");
  }

  const session = await fetchJson<AuthSession>("/api/dev-auth/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email }),
  });

  if (!session.backendToken) {
    throw new Error("Dev auth did not return a backend token.");
  }
  setBackendToken(session.backendToken);
  return session;
};

export const signOut = async (callbackUrl = "/login"): Promise<void> => {
  if (DEV_AUTH_ENABLED) {
    await fetch("/api/dev-auth/logout", {
      method: "POST",
      credentials: "include",
    }).catch(() => undefined);
    setBackendToken(null);
    window.location.href = callbackUrl;
    return;
  }

  const csrfToken = await getCsrfToken();
  const body = new URLSearchParams({
    csrfToken,
    callbackUrl,
    json: "true",
  });

  const response = await fetch("/api/auth/signout", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Auth-Return-Redirect": "1",
    },
    body,
    credentials: "include",
  });

  if (!response.ok) {
    throw new Error(`Sign out failed (${response.status}).`);
  }

  const data = (await response.json()) as SignOutResponse;
  setBackendToken(null);
  if (data?.url) {
    window.location.href = data.url;
    return;
  }

  window.location.href = callbackUrl;
};
