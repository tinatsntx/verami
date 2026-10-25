import { randomUUID } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { createLogger } from "../lib/logger";
import { sanitizeRequestPath } from "../lib/requestPath";

declare module "express-serve-static-core" {
  interface Request {
    requestId?: string;
  }
}

const httpLogger = createLogger("verami-http");

export function requestLogger() {
  return (req: Request, res: Response, next: NextFunction) => {
    const start = process.hrtime.bigint();
    const incomingId = typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"].trim() : "";
    const requestId = incomingId || randomUUID();

    req.requestId = requestId;
    res.setHeader("X-Request-Id", requestId);

    res.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      const user = (req as any).user;

      httpLogger.info(
        {
          requestId,
          method: req.method,
          path: sanitizeRequestPath(req.originalUrl || req.path || req.url),
          status: res.statusCode,
          durationMs: Number(durationMs.toFixed(3)),
          userId: user?.sub
        },
        "http_request"
      );
    });

    next();
  };
}
