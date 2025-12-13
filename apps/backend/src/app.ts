import express, { Express } from "express";
import type { Request, Response } from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import csurf from "csurf";
import cors from "cors";

import { stripeEnabled } from "./config/payments.js";
import { registerCoreMiddleware } from "./middleware/registerCoreMiddleware";
import { requireMembership } from "./middleware/requireMembership";
import { authMiddleware } from "./middleware/auth";
import { router as health } from "./routes/health";
import { router as auth } from "./routes/auth";
import { router as concierge } from "./routes/concierge";
import { conciergeProfilerRouter } from "./routes/conciergeProfiler";
import { router as intake } from "./routes/intake";
import { router as matches } from "./routes/matches";
import { router as verification } from "./routes/verification";
import { router as stakes } from "./routes/stakes";
import { router as feedback } from "./routes/feedback";
import { router as stripe } from "./routes/stripe";
import { stripeWebhookHandler } from "./routes/stripeWebhook";
import { router as paypal } from "./routes/paypal";
import { paypalWebhookHandler } from "./routes/paypalWebhook";
import { router as identity } from "./routes/identity";
import { adminRouter } from "./routes/admin";
import { router as dateStakes } from "./routes/dateStakes";

type CsrfRequest = Request & { csrfToken?: () => string };

export function createApp(): Express {
  const app = express();
  const nodeEnv = process.env.NODE_ENV;
  const isProduction = nodeEnv === "production";
  const enableCsrf = process.env.ENABLE_CSRF === "true" || isProduction;

  const rawOrigins = process.env.FRONTEND_ORIGIN ?? "";
  const configured = rawOrigins
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  const extraAllowed = [
    "https://duet-concierge-web.onrender.com",
    "https://verami.app",
    "https://www.verami.app",
    "https://verami-landing.onrender.com",
    "https://verami-intake-web.onrender.com",
  ];

  const ALLOWED = new Set<string>([...configured, ...extraAllowed]);
  console.log("[duet] CORS ALLOWED:", [...ALLOWED]);

  const corsOpts: cors.CorsOptions = {
    origin(origin, callback) {
      if (!origin || ALLOWED.size === 0 || ALLOWED.has(origin)) {
        callback(null, true);
        return;
      }

      callback(new Error("CORS"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "X-CSRF-Token", "Authorization"],
    optionsSuccessStatus: 204,
  };

  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.setHeader("Vary", "Origin");
    next();
  });
  app.use(cors(corsOpts));
  app.options("*", cors(corsOpts));
  if (isProduction) {
    app.use(helmet());
  }

  if (stripeEnabled) {
    app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), stripeWebhookHandler);
  }
  app.post("/api/paypal/webhook", express.raw({ type: "application/json" }), paypalWebhookHandler);

  registerCoreMiddleware(app);
  const authGuard = authMiddleware();

  app.use(cookieParser() as any);
  app.use("/v1/concierge/profiler", authGuard, requireMembership(), conciergeProfilerRouter);

  if (enableCsrf) {
    const csrfProtection = csurf({
      cookie: {
        httpOnly: true,
        // SameSite "none" required for cross-site XHR with credentials.
        sameSite: "none",
        secure: true,
      },
    });

    app.use(csrfProtection as any);
  }

  app.get("/v1/csrf-token", (req: Request, res: Response) => {
    const csrfRequest = req as CsrfRequest;
    const maker = csrfRequest.csrfToken;
    const token = typeof maker === "function" ? maker() : null;

    res.json({
      ok: true,
      csrfEnabled: Boolean(maker),
      csrfToken: token,
    });
  });

  app.use("/health", health);
  app.use("/v1/auth", auth);
  app.use("/v1/intake", intake);
  app.use("/v1/concierge", authGuard, requireMembership(), concierge);
  app.use("/v1/matches", authGuard, requireMembership(), matches);
  app.use("/v1/verification", verification);
  app.use("/v1", feedback);
  if (stripeEnabled) {
    app.use("/api/stripe", authGuard, stripe);
  }
  app.use("/api/paypal", authGuard, paypal);
  app.use("/api/stakes", authGuard, requireMembership(), stakes);
  app.use("/api/date-stakes", authGuard, requireMembership(), dateStakes);
  app.use("/api/identity", authGuard, identity);
  app.use("/api/admin", authGuard, adminRouter);

  return app;
}
