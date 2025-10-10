const resolvedBaseUrl = (() => {
  const directUrl = import.meta.env.VITE_API_URL;
  if (typeof directUrl === "string" && directUrl.trim().length) {
    return directUrl.trim();
  }

  const legacyUrl = import.meta.env.VITE_API_BASE_URL;
  if (typeof legacyUrl === "string" && legacyUrl.trim().length) {
    return legacyUrl.trim();
  }

  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "verami.app" || host === "www.verami.app") {
      return "https://api.verami.app";
    }
  }

  return "";
})();

const API = resolvedBaseUrl;

export class HttpError extends Error {
  readonly response: Response;

  constructor(response: Response) {
    super(`HTTP ${response.status}`);
    this.response = response;
  }
}

let cachedCsrfToken: string | null = null;
let csrfPromise: Promise<string> | null = null;

function buildUrl(path: string): string {
  if (/^https?:/i.test(path)) {
    return path;
  }
  return `${API}${path}`;
}

async function fetchWithCredentials(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    credentials: "include",
  });
}

async function ensureCsrfToken(): Promise<string> {
  if (cachedCsrfToken !== null) {
    return cachedCsrfToken;
  }

  if (!csrfPromise) {
    csrfPromise = (async () => {
      try {
        const response = await fetchWithCredentials(`${API}/v1/csrf-token`);
        if (!response.ok) {
          if (response.status === 404) {
            cachedCsrfToken = "";
            return cachedCsrfToken;
          }
          throw new HttpError(response);
        }
        const payload = (await response.json()) as { csrfToken?: string | null };
        const tokenFromPayload = payload?.csrfToken;
        cachedCsrfToken =
          typeof tokenFromPayload === "string" && tokenFromPayload ? tokenFromPayload : "";
        return cachedCsrfToken;
      } catch (error) {
        if (error instanceof HttpError) {
          throw error;
        }
        cachedCsrfToken = "";
        return cachedCsrfToken;
      }
    })().finally(() => {
      csrfPromise = null;
    });
  }

  return csrfPromise!;
}

export async function getJSON<T>(path: string): Promise<T> {
  const response = await fetchWithCredentials(buildUrl(path));
  if (!response.ok) {
    throw new HttpError(response);
  }
  return (await response.json()) as T;
}

export async function postJSON<T>(path: string, body: unknown): Promise<T> {
  const csrfToken = await ensureCsrfToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (csrfToken) {
    headers["X-CSRF-Token"] = csrfToken;
  }

  const response = await fetchWithCredentials(buildUrl(path), {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new HttpError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export { API };

