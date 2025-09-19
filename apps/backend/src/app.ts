import express, { Express } from "express";

import { registerCoreMiddleware } from "./middleware/registerCoreMiddleware";
import { router as health } from "./routes/health";
import { router as concierge } from "./routes/concierge";
import { router as matches } from "./routes/matches";
import { router as stakes } from "./routes/stakes";
import { router as feedback } from "./routes/feedback";

export function createApp(): Express {
  const app = express();

  registerCoreMiddleware(app);

  app.use("/health", health);
  app.use("/v1/concierge", concierge);
  app.use("/v1/matches", matches);
  app.use("/v1", stakes);
  app.use("/v1", feedback);

  return app;
}