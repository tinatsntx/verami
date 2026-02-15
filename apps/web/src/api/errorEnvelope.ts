import { HttpError } from "./http";

export type ApiErrorDetails = {
  fields?: Record<string, string | string[]>;
  retryable?: boolean;
  reason?: string;
  service?: string;
  [key: string]: unknown;
};

export type ApiErrorPayload = {
  code?: string;
  message?: string;
  requestId?: string | null;
  details?: ApiErrorDetails;
};

export async function readErrorEnvelope(error: unknown): Promise<ApiErrorPayload | null> {
  if (!(error instanceof HttpError)) {
    return null;
  }
  try {
    const cloned = error.response.clone();
    const data = (await cloned.json()) as unknown;
    if (!data || typeof data !== "object") {
      return null;
    }
    const record = data as Record<string, unknown>;
    const errorValue = record.error;
    if (errorValue && typeof errorValue === "object") {
      return errorValue as ApiErrorPayload;
    }
    if (typeof errorValue === "string") {
      return {
        code: errorValue.toUpperCase(),
        message: typeof record.message === "string" ? record.message : undefined,
        details: {
          reason: errorValue,
        },
      };
    }
    if (typeof record.message === "string" || typeof record.code === "string") {
      return {
        code: typeof record.code === "string" ? record.code : undefined,
        message: typeof record.message === "string" ? record.message : undefined,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function resolveRequestId(error: unknown, envelope?: ApiErrorPayload | null): string | null {
  if (envelope?.requestId) {
    return envelope.requestId;
  }
  if (error instanceof HttpError) {
    const header = error.response.headers.get("X-Request-Id");
    return header && header.trim().length ? header.trim() : null;
  }
  return null;
}

export function normalizeFieldErrors(fields?: Record<string, unknown>): Record<string, string> {
  if (!fields) return {};
  return Object.entries(fields).reduce<Record<string, string>>((acc, [key, value]) => {
    if (typeof value === "string") {
      acc[key] = value;
      return acc;
    }
    if (Array.isArray(value)) {
      const first = value.find((entry) => typeof entry === "string" && entry.trim().length) as string | undefined;
      if (first) {
        acc[key] = first;
      }
    }
    return acc;
  }, {});
}

export function isRetryableError(envelope: ApiErrorPayload | null, error: unknown): boolean {
  if (envelope?.details?.retryable) {
    return true;
  }
  if (envelope?.code === "UPSTREAM_UNAVAILABLE") {
    return true;
  }
  if (error instanceof HttpError) {
    return error.response.status >= 500;
  }
  return false;
}

export function logRequestId(context: string, requestId: string | null) {
  if (!requestId || !import.meta.env.DEV) {
    return;
  }
  console.info(`[${context}] requestId=${requestId}`);
}
