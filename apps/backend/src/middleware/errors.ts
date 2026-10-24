import type { NextFunction, Request, RequestHandler, Response } from "express";
import { isSensitiveExportDownloadPath, sanitizeRequestPath } from "../lib/requestPath";

export type ErrorDetails = {
  fields?: Record<string, string[]>;
  retryable?: boolean;
  reason?: string;
  [key: string]: unknown;
};

export class AppError extends Error {
  statusCode: number;
  code: string;
  details?: ErrorDetails;

  constructor(statusCode: number, code: string, message?: string, details?: ErrorDetails) {
    super(message || code);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export const asyncHandler =
  (fn: RequestHandler): RequestHandler =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export function requestContext() {
  return (req: Request, res: Response, next: NextFunction) => {
    const rid = (req as any).requestId || req.headers["x-request-id"];
    if (rid) {
      res.setHeader("X-Request-Id", String(rid));
    }
    next();
  };
}

type ErrorEnvelope = {
  error: {
    code: string;
    message: string;
    requestId: string | null;
    details?: ErrorDetails;
  };
};

const normalizeErrorCode = (code: string): string => {
  if (!code) return "INTERNAL_ERROR";
  return code.trim().toUpperCase();
};

const resolveRequestId = (req: Request): string | null => {
  const raw = (req as any).requestId ?? req.headers["x-request-id"];
  if (typeof raw === "string" && raw.trim()) {
    return raw.trim();
  }
  return null;
};

export function buildErrorEnvelope(req: Request, code: string, message: string, details?: ErrorDetails): ErrorEnvelope {
  const envelope: ErrorEnvelope = {
    error: {
      code: normalizeErrorCode(code),
      message,
      requestId: resolveRequestId(req),
    },
  };
  if (details && Object.keys(details).length > 0) {
    envelope.error.details = details;
  }
  return envelope;
}

export function errorHandler(logger: { error: (meta: any, msg?: string) => void }) {
  return (err: any, req: Request, res: Response, _next: NextFunction) => {
    const isCsrfError = err?.code === "EBADCSRFTOKEN";
    const status = err instanceof AppError ? err.statusCode : isCsrfError ? 403 : 500;
    const code = err instanceof AppError ? err.code : isCsrfError ? "FORBIDDEN" : "INTERNAL_ERROR";
    const message = err instanceof AppError
      ? err.message
      : isCsrfError
        ? "Invalid security token"
        : "Internal server error";
    const requestId = resolveRequestId(req);
    const details = err instanceof AppError
      ? err.details
      : isCsrfError
        ? { reason: "csrf_invalid" }
        : undefined;

    logger.error(
      {
        requestId,
        path: sanitizeRequestPath(req.originalUrl || req.path || req.url),
        method: req.method,
        status,
        code: normalizeErrorCode(code),
        err: isSensitiveExportDownloadPath(req.originalUrl || req.path || req.url)
          ? undefined : err?.stack || err?.message || err
      },
      "request_error"
    );

    res.status(status).json(buildErrorEnvelope(req, code, message, details));
  };
}
