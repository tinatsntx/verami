import express, { type Express, type RequestHandler } from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import { requestLogger } from "./requestLogger";
import { requestContext } from "./errors";

export function registerCoreMiddleware(app: Express): void {
  app.disable("x-powered-by");

  if (process.env.NODE_ENV === "production") {
    app.use(helmet());
  }

  app.use(requestLogger());
  app.use(requestContext());
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));

  if (process.env.NODE_ENV !== "test") {
    const globalLimiter = rateLimit({
      windowMs: 15 * 60 * 1000, // 15 minutes
      limit: 1000,
      standardHeaders: true,
      legacyHeaders: false,
    }) as unknown as RequestHandler;
    app.use(globalLimiter);
  }
}
