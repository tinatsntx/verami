import { clearBackendToken, ensureBackendToken, getSession } from "../lib/authClient";
import { readInviteToken } from "../lib/inviteStorage";

// Default production API host for the main app.
const DEFAULT_PROD_API = "https://api.verami.app";
// Legacy backend that powers the intake flow.
export const LEGACY_INTAKE_API = "https://duet-concierge.onrender.com";

const normalizeBase = (value?: string | null): string => {
  if (typeof value !== "string") {
    return "";
  }
  const trimmed = value.trim();
  if (!trimmed.length) {
    return "";
  }
  const normalized = trimmed.replace(/\/+$/, "");
  if (/^https?:\/\//i.test(normalized)) {
    return normalized;
  }
  if (normalized.startsWith("//")) {
    return `https:${normalized}`;
  }
  return `https://${normalized}`;
};

function detectProductionHostBaseForHost(host: string, preferLegacyIntake: boolean): string {
  if (host === "intake.verami.app") {
    return preferLegacyIntake ? LEGACY_INTAKE_API : DEFAULT_PROD_API;
  }
  if (host === "verami.app" || host === "www.verami.app") {
    return DEFAULT_PROD_API;
  }
  if (host.includes("duet-concierge-web.onrender.com") || host.includes("verami-intake-web-node.onrender.com")) {
    return LEGACY_INTAKE_API;
  }
  return "";
}

type ApiBaseResolutionInput = {
  explicitPrimary?: string | null;
  explicitMember?: string | null;
  host?: string | null;
  preferLegacyIntake?: boolean;
};

type ApiBaseResolution = {
  api: string;
  isLegacyIntake: boolean;
  primaryApi: string;
  memberApi: string;
};

export function resolveApiBases({
  explicitPrimary,
  explicitMember,
  host,
  preferLegacyIntake = false,
}: ApiBaseResolutionInput = {}): ApiBaseResolution {
  const normalizedPrimary = normalizeBase(explicitPrimary);
  const normalizedMember = normalizeBase(explicitMember);
  const resolvedHost = typeof host === "string" ? host.trim().toLowerCase() : "";
  const hostOverride = resolvedHost.length ? detectProductionHostBaseForHost(resolvedHost, preferLegacyIntake) : "";

  const api = normalizedPrimary || hostOverride || DEFAULT_PROD_API;
  const isLegacyIntake = api === LEGACY_INTAKE_API;

  return {
    api,
    isLegacyIntake,
    primaryApi: isLegacyIntake ? DEFAULT_PROD_API : api,
    memberApi: normalizedMember || api,
  };
}

const resolvedBases = resolveApiBases({
  explicitPrimary: import.meta.env.VITE_API_BASE_URL,
  explicitMember: import.meta.env.VITE_MEMBER_API_BASE_URL,
  host: typeof window === "undefined" ? "" : window.location.hostname,
  preferLegacyIntake: String(import.meta.env.VITE_USE_LEGACY_INTAKE_API ?? "").toLowerCase() === "true",
});

export const API = resolvedBases.api;
export const IS_LEGACY_INTAKE = resolvedBases.isLegacyIntake;
export const PRIMARY_API = resolvedBases.primaryApi;

export const MEMBER_API = resolvedBases.memberApi;
const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const CSRF_CACHE_TTL_MS = 10 * 60 * 1000;
const BACKEND_TOKEN_STORAGE_KEY = "verami:backend-token";

type CsrfCacheEntry = {
  base: string;
  token: string | null;
  fetchedAt: number;
};

let csrfCache: CsrfCacheEntry | null = null;
let inflightCsrf: Promise<string | null> | null = null;

export class HttpError extends Error {
  readonly response: Response;

  constructor(response: Response) {
    super(`HTTP ${response.status}`);
    this.response = response;
  }
}

const resolveRequestTarget = (path: string, baseOverride?: string | null) => {
  if (/^https?:/i.test(path)) {
    const base =
      baseOverride && path.startsWith(baseOverride)
        ? baseOverride
        : !baseOverride && path.startsWith(API)
          ? API
          : null;
    return {
      url: path,
      base
    };
  }
  const base = baseOverride ?? API;
  return {
    url: `${base}${path}`,
    base
  };
};

const readBackendToken = (): string | null => {
  if (typeof window === "undefined") {
    return null;
  }
  return window.sessionStorage.getItem(BACKEND_TOKEN_STORAGE_KEY);
};

const shouldAttachCsrf = (method?: string): boolean => {
  if (!method) {
    return false;
  }
  const normalized = method.toUpperCase();
  return UNSAFE_METHODS.has(normalized);
};

const PUBLIC_NO_AUTH_PREFIXES = ["/v1/verification/phone/"];

const shouldAttachAuth = (path: string): boolean => {
  for (const prefix of PUBLIC_NO_AUTH_PREFIXES) {
    if (path.startsWith(prefix)) {
      return false;
    }
  }
  return true;
};

const toPathname = (path: string): string => {
  if (!/^https?:/i.test(path)) {
    return path;
  }
  try {
    return new URL(path).pathname;
  } catch {
    return path;
  }
};

const fetchCsrfToken = async (base: string): Promise<string | null> => {
  try {
    const response = await fetch(`${base}/v1/csrf-token`, {
      credentials: "include",
    });
    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as {
      csrfEnabled?: boolean;
      csrfToken?: string | null;
    };
    if (!data?.csrfEnabled) {
      return null;
    }
    const token = typeof data.csrfToken === "string" ? data.csrfToken.trim() : "";
    return token.length ? token : null;
  } catch {
    return null;
  }
};

const ensureLegacyCsrf = async (base: string, forceRefresh = false): Promise<string | null> => {
  const now = Date.now();
  if (!forceRefresh && csrfCache && csrfCache.base === base && now - csrfCache.fetchedAt < CSRF_CACHE_TTL_MS) {
    return csrfCache.token;
  }
  if (!forceRefresh && inflightCsrf) {
    return inflightCsrf;
  }
  const loader = fetchCsrfToken(base);
  if (!forceRefresh) {
    inflightCsrf = loader.finally(() => {
      inflightCsrf = null;
    });
  }
  const token = await loader;
  csrfCache = { base, token, fetchedAt: Date.now() };
  return token;
};

const maybeAttachCsrf = async (
  headers: Record<string, string>,
  base: string | null,
  method?: string,
  forceRefresh = false,
): Promise<boolean> => {
  if (!base || !shouldAttachCsrf(method)) {
    return false;
  }
  if (headers["X-CSRF-Token"]) {
    return true;
  }
  const token = await ensureLegacyCsrf(base, forceRefresh);
  if (token) {
    headers["X-CSRF-Token"] = token;
    return true;
  }
  return false;
};

async function request<T>(path: string, init: RequestInit = {}, baseOverride?: string | null): Promise<T> {
  const hasBody = init.body !== undefined && init.body !== null;
  const method = (init.method ?? (hasBody ? "POST" : "GET")).toString().toUpperCase();
  const target = resolveRequestTarget(path, baseOverride);
  const requestPath = toPathname(path);

  const execute = async (forceRefresh: boolean): Promise<Response> => {
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(init.headers as Record<string, string>),
    };

    const isFormData =
      typeof FormData !== "undefined" && init.body && typeof (FormData) !== "undefined" && init.body instanceof FormData;

    if (isFormData) {
      delete headers["Content-Type"];
    } else if (hasBody && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    if (!headers.Authorization && target.base !== null && shouldAttachAuth(requestPath)) {
      const token = await ensureBackendToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }

    if (!headers["X-Invite-Token"] && target.base !== null) {
      const inviteToken = readInviteToken();
      if (inviteToken) {
        headers["X-Invite-Token"] = inviteToken;
      }
    }

    if (!headers.Authorization) {
      await maybeAttachCsrf(headers, target.base, method, forceRefresh);
    }

    return fetch(target.url, {
      credentials: "include",
      ...init,
      method,
      headers,
    });
  };

  let response = await execute(false);

  if (response.status === 401 && readBackendToken()) {
    clearBackendToken();
    try {
      await getSession();
    } catch {
      // ignore refresh failures
    }
    response = await execute(false);
  }

  if (response.status === 403 && shouldAttachCsrf(method)) {
    csrfCache = null;
    inflightCsrf = null;
    response = await execute(true);
  }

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

export function getJSON<T>(path: string, init?: RequestInit): Promise<T> {
  return request<T>(path, init);
}

export function postJSON<T>(path: string, body?: unknown, init?: RequestInit): Promise<T> {
  const initWithDefaults: RequestInit = {
    method: "POST",
    ...(init ?? {}),
  };
  if (body !== undefined && initWithDefaults.body === undefined) {
    initWithDefaults.body = JSON.stringify(body);
  }
  return request<T>(path, initWithDefaults);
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

export function postFormData<T>(path: string, formData: FormData): Promise<T> {
  return request<T>(path, {
    method: "POST",
    body: formData,
  });
}

export function getPrimaryJSON<T>(path: string, init?: RequestInit): Promise<T> {
  return request<T>(path, init, PRIMARY_API);
}

export function postPrimaryJSON<T>(path: string, body?: unknown, init?: RequestInit): Promise<T> {
  const initWithDefaults: RequestInit = {
    method: "POST",
    ...(init ?? {}),
  };
  if (body !== undefined && initWithDefaults.body === undefined) {
    initWithDefaults.body = JSON.stringify(body);
  }
  return request<T>(path, initWithDefaults, PRIMARY_API);
}

export function deletePrimaryJSON<T>(path: string): Promise<T> {
  return request<T>(path, { method: "DELETE" }, PRIMARY_API);
}

export function getLegacyJSON<T>(path: string, init?: RequestInit): Promise<T> {
  return request<T>(path, init, LEGACY_INTAKE_API);
}

export function postLegacyJSON<T>(path: string, body?: unknown, init?: RequestInit): Promise<T> {
  const initWithDefaults: RequestInit = {
    method: "POST",
    ...(init ?? {}),
  };
  if (body !== undefined && initWithDefaults.body === undefined) {
    initWithDefaults.body = JSON.stringify(body);
  }
  return request<T>(path, initWithDefaults, LEGACY_INTAKE_API);
}

export function getMemberJSON<T>(path: string, init?: RequestInit): Promise<T> {
  return request<T>(path, init, MEMBER_API);
}

export function postMemberJSON<T>(path: string, body?: unknown, init?: RequestInit): Promise<T> {
  const initWithDefaults: RequestInit = {
    method: "POST",
    ...(init ?? {}),
  };
  if (body !== undefined && initWithDefaults.body === undefined) {
    initWithDefaults.body = JSON.stringify(body);
  }
  return request<T>(path, initWithDefaults, MEMBER_API);
}

export function postMemberFormData<T>(path: string, formData: FormData): Promise<T> {
  return request<T>(
    path,
    {
      method: "POST",
      body: formData,
    },
    MEMBER_API,
  );
}

export function patchMemberJSON<T>(path: string, body: unknown): Promise<T> {
  return request<T>(
    path,
    {
      method: "PATCH",
      body: JSON.stringify(body),
    },
    MEMBER_API,
  );
}

export function deleteMemberJSON<T>(path: string): Promise<T> {
  return request<T>(path, { method: "DELETE" }, MEMBER_API);
}
