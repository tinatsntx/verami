import cors from "cors";
import express, { type Express } from "express";

export function registerCoreMiddleware(app: Express): void {
  app.disable("x-powered-by");

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cors());

  // TODO: add helmet, request logging, rate limiting, csrf, and validation middleware.
}