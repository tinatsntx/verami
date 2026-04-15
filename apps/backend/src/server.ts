import "dotenv/config";

import { createApp } from "./app";
import { assertRuntimeSafety } from "./bootstrap/runtimeSafety";
import { mountEmailRoutes } from "./server/authEmail";
import { seedGodModeUsers } from "./services/godMode";
import { createServer } from "http";

assertRuntimeSafety();
const app = createApp();

void seedGodModeUsers().catch((error) => {
  console.error("[god-mode] failed to seed test accounts", error);
});

mountEmailRoutes(app);

app.get("/", (_req, res) => {
  res
    .type("text/plain")
    .send("Duet Concierge backend is running. See /health for status.");
});

const port = Number(process.env.PORT) || 4000;
const host = process.env.HOST ?? "0.0.0.0";
const server = createServer(app);

server.listen(port, host, () => {
  const displayHost = host === "0.0.0.0" ? "localhost" : host;
  console.log("[duet] API listening on http://" + displayHost + ":" + port + " (bound to " + host + ")");
});

let shuttingDown = false;
const shutdown = (signal: NodeJS.Signals) => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.info(`[duet] received ${signal}, shutting down HTTP server`);
  server.close((error) => {
    if (error) {
      console.error("[duet] HTTP shutdown failed", error);
      process.exit(1);
      return;
    }
    process.exit(0);
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

