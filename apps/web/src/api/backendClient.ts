import { API } from "./http";
import { getBackendToken } from "../lib/authClient";

export class BackendError extends Error {
  readonly status: number;
  readonly response: Response;

  constructor(response: Response) {
    super(`Backend request failed (${response.status})`);
    this.status = response.status;
    this.response = response;
  }
}

type BackendRequestInit = RequestInit & {
  jsonBody?: unknown;
};

export async function backendRequest<T>(path: string, init: BackendRequestInit = {}): Promise<T> {
  const { jsonBody, ...fetchInit } = init;
  const token = getBackendToken();
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(fetchInit.headers as Record<string, string>),
  };

  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  let body = fetchInit.body;
  if (jsonBody !== undefined) {
    body = JSON.stringify(jsonBody);
    if (!headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
  }

  const response = await fetch(`${API}${path}`, {
    ...fetchInit,
    body,
    headers,
    credentials: "include",
  });

  if (!response.ok) {
    throw new BackendError(response);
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
  } catch {
    return undefined as T;
  }
}
