const resolvedBaseUrl = (() => {
  const primary = import.meta.env.VITE_API_URL;
  if (typeof primary === "string" && primary.trim().length > 0) {
    return primary.trim();
  }

  const legacy = import.meta.env.VITE_API_BASE_URL;
  if (typeof legacy === "string" && legacy.trim().length > 0) {
    return legacy.trim();
  }

  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "verami.app" || host === "www.verami.app") {
      return "https://api.verami.app";
    }
  }

  return "";
})();

export const API = resolvedBaseUrl;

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
  return `${API}${path}`;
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

