import "dotenv/config";

import path from "path";
import express from "express";

import { env } from "@duet/config";

import { createApp } from "./app";
import { mountEmailRoutes } from "./server/authEmail";

const app = createApp();

app.use((_, res, next) => {
  res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  next();
});

// Lightweight health route
app.get("/healthz", (_req, res) => res.status(200).send("ok"));

mountEmailRoutes(app);

const clientDir = path.join(process.cwd(), process.env.CLIENT_DIR || "dist");
app.use(express.static(clientDir, { index: false, maxAge: "1y" }));

// Keep API routes above; this catch-all serves index.html for deep links.
app.get("*", (req, res, next) => {
  if (
    req.path.startsWith("/api/") ||
    req.path === "/api" ||
    req.path.startsWith("/v1/") ||
    req.path === "/v1" ||
    req.path.startsWith("/health")
  ) {
    return next();
  }

  res.sendFile(path.join(clientDir, "index.html"));
});

const port = env.PORT;
const host = process.env.HOST ?? "0.0.0.0";
app.listen(port, host, () => {
  console.log(`[duet] API listening on http://${host}:${port}`);
});
