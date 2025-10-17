const DEFAULT_LOCAL_BASE = "http://127.0.0.1:4000";
const DEFAULT_PROD_LEGACY = "https://api.verami.app";

const normalizeBase = (value?: string | null): string => {
  if (typeof value !== "string") {
    return "";
  }
  const trimmed = value.trim();
  if (!trimmed.length) {
    return "";
  }
  return trimmed.replace(/\/+$/, "");
};

const detectProductionHostBase = (): string => {
  if (typeof window === "undefined") {
    return "";
  }
  const host = window.location.hostname;
  if (host === "verami.app" || host === "www.verami.app") {
    return DEFAULT_PROD_LEGACY;
  }
  return "";
};

const resolvedPrimaryBase = (() => {
  const explicitPrimary = normalizeBase(import.meta.env.VITE_API_URL);
  if (explicitPrimary) {
    return explicitPrimary;
  }

  const legacyEnv = normalizeBase(import.meta.env.VITE_API_BASE_URL);
  if (legacyEnv) {
    return legacyEnv;
  }

  const inferred = detectProductionHostBase();
  if (inferred) {
    return inferred;
  }

  return DEFAULT_LOCAL_BASE;
})();

const resolvedLegacyBase = (() => {
  const explicitLegacy = normalizeBase(import.meta.env.VITE_LEGACY_API_URL);
  if (explicitLegacy) {
    return explicitLegacy;
  }

  const legacyEnv = normalizeBase(import.meta.env.VITE_API_BASE_URL);
  if (legacyEnv) {
    return legacyEnv;
  }

  if (/codex/i.test(resolvedPrimaryBase)) {
    return DEFAULT_PROD_LEGACY;
  }

  const inferred = detectProductionHostBase();
  if (inferred) {
    return inferred;
  }

  return resolvedPrimaryBase;
})();

export const API = resolvedPrimaryBase;
export const LEGACY_API = resolvedLegacyBase;
const legacyPathPattern = /^\/v1(\/|$)/;

export class HttpError extends Error {
  readonly response: Response;

  constructor(response: Response) {
    super(`HTTP ${response.status}`);
    this.response = response;
  }
}

function buildUrl(path: string): string {
  if (/^https?:/i.test(path)) {
    return path;
  }
  const base = legacyPathPattern.test(path) ? LEGACY_API : API;
  return `${base}${path}`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const hasBody = init.body !== undefined && init.body !== null;
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(init.headers as Record<string, string>),
  };

  if (hasBody && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(buildUrl(path), {
    credentials: "include",
    ...init,
    headers,
  });

  if (!response.ok) {
    throw new HttpError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  if (!text) {
    return undefined as T;
  }

  try {
    return JSON.parse(text) as T;
  } catch (error) {
    return undefined as T;
  }
}

export function getJSON<T>(path: string): Promise<T> {
  return request<T>(path);
}

export function postJSON<T>(path: string, body?: unknown): Promise<T> {
  const init: RequestInit = {
    method: "POST",
  };
  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }
  return request<T>(path, init);
}

export function patchJSON<T>(path: string, body: unknown): Promise<T> {
  return request<T>(path, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteJSON<T>(path: string): Promise<T> {
  return request<T>(path, { method: "DELETE" });
}

