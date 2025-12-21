export type AuthSession = {
  user?: {
    id?: string;
    name?: string | null;
    email?: string | null;
    image?: string | null;
  };
  expires?: string;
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

export const getSession = async (): Promise<AuthSession | null> => {
  const response = await fetch("/api/auth/session", { credentials: "include" });
  if (!response.ok) {
    throw new Error(`Request failed (${response.status}).`);
  }
  const data = (await response.json()) as AuthSession | null;
  if (!data || Object.keys(data).length === 0) {
    return null;
  }
  return data;
};

export const signIn = async (providerId: string, callbackUrl: string): Promise<void> => {
  const csrfToken = await getCsrfToken();
  const body = new URLSearchParams({
    csrfToken,
    callbackUrl,
    json: "true",
  });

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
    window.location.href = data.url;
    return;
  }

  throw new Error(data?.error ?? "Sign in failed.");
};

export const signOut = async (callbackUrl: string): Promise<void> => {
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
  if (data?.url) {
    window.location.href = data.url;
    return;
  }

  window.location.href = callbackUrl;
};
