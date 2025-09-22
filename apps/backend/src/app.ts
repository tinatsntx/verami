import express, { Express } from "express";

import { registerCoreMiddleware } from "./middleware/registerCoreMiddleware";
import { router as health } from "./routes/health";
import { router as auth } from "./routes/auth";
import { router as concierge } from "./routes/concierge";
import { router as intake } from "./routes/intake";
import { router as matches } from "./routes/matches";
import { router as verification } from "./routes/verification";
import { router as stakes } from "./routes/stakes";
import { router as feedback } from "./routes/feedback";

export function createApp(): Express {
  const app = express();

  registerCoreMiddleware(app);

  app.use("/health", health);
  app.use("/v1/auth", auth);
  app.use("/v1/intake", intake);
  app.use("/v1/concierge", concierge);
  app.use("/v1/matches", matches);
  app.use("/v1/verification", verification);
  app.use("/v1", stakes);
  app.use("/v1", feedback);

  return app;
}