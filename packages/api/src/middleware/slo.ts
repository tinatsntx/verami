import { NextFunction, Request, Response } from "express";
import { SLOMonitor } from "../telemetry/slo";
import { createLogger } from "../lib/logger";
import { env } from "../config/env";
import { sanitizeRequestPath } from "../lib/requestPath";

const sloLogger = createLogger("verami-slo");
export const sloMonitor = new SLOMonitor(env.SLO_TARGET);

export function sloMiddleware(req: Request, res: Response, next: NextFunction) {
  res.on("finish", () => {
    sloMonitor.record(res.statusCode);
    if (sloMonitor.shouldAlert()) {
      sloLogger.warn(
        {
          path: sanitizeRequestPath(req.originalUrl || req.path || req.url),
          method: req.method,
          statusCode: res.statusCode,
          errorRate: sloMonitor.errorRate
        },
        "error budget exhausted"
      );
    }
  });
  next();
}
