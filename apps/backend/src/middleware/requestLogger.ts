import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "crypto";
import { sanitizeRequestPath } from "../lib/requestPath";

type KnownUser = { id?: string; sub?: string };

export function requestLogger() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = process.hrtime.bigint();
    const incomingId = typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"].trim() : "";
    const requestId = incomingId || `req_${randomUUID()}`;

    (req as any).requestId = requestId;
    res.setHeader("X-Request-Id", requestId);

    res.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      const user: KnownUser | undefined =
        (req as any).membershipUser || (req as any).user || undefined;

      const log = {
        level: "info",
        msg: "http_request",
        requestId,
        method: req.method,
        path: sanitizeRequestPath(req.originalUrl || req.path || req.url),
        status: res.statusCode,
        durationMs: Number(durationMs.toFixed(3)),
        userId: user?.id || user?.sub,
      };

      console.log(JSON.stringify(log));
    });

    next();
  };
}
