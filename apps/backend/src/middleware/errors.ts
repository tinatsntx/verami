import type { NextFunction, Request, RequestHandler, Response } from "express";

export class AppError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;

  constructor(statusCode: number, code: string, message?: string, details?: unknown) {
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

export function errorHandler(logger: { error: (meta: any, msg?: string) => void }) {
  return (err: any, req: Request, res: Response, _next: NextFunction) => {
    const status = err instanceof AppError ? err.statusCode : 500;
    const code = err instanceof AppError ? err.code : "internal_error";
    const requestId = (req as any).requestId;

    logger.error(
      {
        requestId,
        path: req.path,
        method: req.method,
        status,
        code,
        err: err?.stack || err?.message || err
      },
      "request_error"
    );

    res.status(status).json({
      ok: false,
      error: code,
      message: err instanceof AppError ? err.message : "Internal server error",
      requestId
    });
  };
}
