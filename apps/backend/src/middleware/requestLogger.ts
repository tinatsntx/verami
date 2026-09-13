import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "crypto";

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
        path: (req.path || req.url.split("?")[0] || "/").replace(/(deletion-export\/download\/)[^/]+/, "$1:redacted"),
        status: res.statusCode,
        durationMs: Number(durationMs.toFixed(3)),
        userId: user?.id || user?.sub,
      };

      console.log(JSON.stringify(log));
    });

    next();
  };
}
