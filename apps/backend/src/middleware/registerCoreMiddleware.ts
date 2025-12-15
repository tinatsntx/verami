import express, { type Express } from "express";
import { requestLogger } from "./requestLogger";
import { requestContext } from "./errors";

export function registerCoreMiddleware(app: Express): void {
  app.disable("x-powered-by");

  app.use(requestLogger());
  app.use(requestContext());
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));

  // TODO: add helmet, request logging, rate limiting, csrf, and validation middleware.
}
