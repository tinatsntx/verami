jules-6302060505935835099-aa42dd44
import express, { type Express, type RequestHandler } from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import express, { type Express } from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
 main
import { requestLogger } from "./requestLogger";
import { requestContext } from "./errors";

export function registerCoreMiddleware(app: Express): void {
  app.disable("x-powered-by");

  if (process.env.NODE_ENV === "production") {
    app.use(helmet());
  }

jules-6302060505935835099-aa42dd44
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 1000, // limit each IP to 1000 requests per windowMs
    standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  });

  app.use(limiter as unknown as express.RequestHandler);

main
  app.use(requestLogger());
  app.use(requestContext());
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));

jules-6302060505935835099-aa42dd44
  if (process.env.NODE_ENV !== "test") {
    const globalLimiter = rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      limit: 1000,
      standardHeaders: true,
      legacyHeaders: false,
    }) as unknown as RequestHandler;
    app.use(globalLimiter);
  }
  // TODO: add request logging, csrf, and validation middleware.
main
}
