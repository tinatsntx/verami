import { randomUUID } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { createLogger } from "../lib/logger";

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
          path: req.path || req.url.split("?")[0] || "/",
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
