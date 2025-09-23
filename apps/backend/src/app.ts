import express, { Express } from "express";
import type { Request, Response } from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import csurf from "csurf";
import cors from "cors";

import { registerCoreMiddleware } from "./middleware/registerCoreMiddleware";
import { router as health } from "./routes/health";
import { router as auth } from "./routes/auth";
import { router as concierge } from "./routes/concierge";
import { router as intake } from "./routes/intake";
import { router as matches } from "./routes/matches";
import { router as verification } from "./routes/verification";
import { router as stakes } from "./routes/stakes";
import { router as feedback } from "./routes/feedback";

type CsrfRequest = Request & { csrfToken: () => string };

export function createApp(): Express {
  const app = express();
  const nodeEnv = process.env.NODE_ENV;
  const isProduction = nodeEnv === "production";
  const isCsrfEnabled = process.env.ENABLE_CSRF === "true" || isProduction;
  const corsOrigin = process.env.FRONTEND_ORIGIN;

  app.use(
    cors({
      origin: corsOrigin,
      credentials: true,
    }),
  );
  app.options(
    "*",
    cors({
      origin: corsOrigin,
      credentials: true,
    }),
  );

  if (isProduction) {
    app.set("trust proxy", 1);
    app.use(helmet());
  }

  registerCoreMiddleware(app);

  app.use(cookieParser() as any);

  if (isCsrfEnabled) {
    const csrfProtection = csurf({
      cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: isProduction,
      },
    });

    app.use(csrfProtection as any);

    app.get("/v1/csrf-token", (req: Request, res: Response) => {
      const token = (req as CsrfRequest).csrfToken();
      res.json({ ok: true, csrfToken: token });
    });
  }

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
