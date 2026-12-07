import { memberSettingsRouter } from "./routes/memberSettings";
import { dateJourneyRouter } from "./routes/dateJourney";
import { mobileRouter } from './routes/mobile';
import express, { Express } from "express";
import type { Request, Response } from "express";
import cookieParser from "cookie-parser";
import csurf from "csurf";
import cors from "cors";
import path from "path";

import { stripeEnabled } from "./config/payments.js";
import { buildCorsOptions } from "./config/cors.js";
import { registerCoreMiddleware } from "./middleware/registerCoreMiddleware";
import { requireMembership } from "./middleware/requireMembership";
import { authMiddleware } from "./middleware/auth";
import { requireHighTrust, requireLaunchGate, requireRcfaComplete } from "./middleware/requireLaunchGate";
import { requireStepUpVerification } from "./middleware/requireStepUpVerification";
import { trackUserActivity } from "./middleware/trackUserActivity";
import { asyncHandler, errorHandler } from "./middleware/errors";
import { router as health } from "./routes/health";
import { memberBlocksRouter } from "./routes/memberBlocks";
import { memberInteractionGuard } from "./middleware/memberInteraction";
import { nativeAuthRouter } from "./routes/nativeAuth";
import { router as auth } from "./routes/auth";
import { router as concierge } from "./routes/concierge";
import { router as onboarding } from "./routes/onboarding";
import { conciergeTurnRouter } from "./routes/conciergeTurn";
import { conciergeProfilerRouter } from "./routes/conciergeProfiler";
import { router as intake } from "./routes/intake";
import { router as geo } from "./routes/geo";
import { router as launch } from "./routes/launch";
import { router as matches } from "./routes/matches";
import { router as verification } from "./routes/verification";
import { router as verify } from "./routes/verify";
import { router as idv } from "./routes/idv";
import { router as credentials, publicRouter as credentialsPublic } from "./routes/credentials";
import { router as stakes } from "./routes/stakes";
import { router as feedback } from "./routes/feedback";
import { router as stripe } from "./routes/stripe";
import { stripeWebhookHandler } from "./routes/stripeWebhook";
import { router as paypal } from "./routes/paypal";
import { paypalWebhookHandler } from "./routes/paypalWebhook";
import { router as identity, publicRouter as identityPublic } from "./routes/identity";
import { router as invites } from "./routes/invites";
import { router as referrals } from "./routes/referrals";
import { adminRouter } from "./routes/admin";
import { router as dateStakes } from "./routes/dateStakes";
import { meRouter } from "./routes/me";
import { dashboardRouter } from "./routes/dashboard";
import { reportsRouter } from "./routes/reports";
import { router as safetySignals } from "./routes/safetySignals";
import { router as rcfa } from "./routes/rcfa";
import { accountDeletionRouter } from "./routes/accountDeletion";
import { emailPreferencesRouter, emailUnsubscribeRouter } from "./routes/emailPreferences";
import { router as photos } from "./routes/photos";
import { publicRouter as calendarPublic, router as calendar } from "./routes/calendar";
import { agentRouter } from "./routes/agent";
import { mountEmailRoutes } from "./server/authEmail";

type CsrfRequest = Request & { csrfToken?: () => string };

const disableAdminResponseCaching: express.RequestHandler = (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
};

function hasBearerAuthorization(req: Request): boolean {
  const authorization = req.headers.authorization;
  return typeof authorization === "string" && /^Bearer\s+\S+/i.test(authorization);
}

export function createApp(): Express {
  const app = express();
  const nodeEnv = process.env.NODE_ENV;
  const isProduction = nodeEnv === "production";
  const enableCsrf = process.env.ENABLE_CSRF === "true" || isProduction;

  const corsOpts = buildCorsOptions();

  app.set("trust proxy", 1);
  app.use(
    "/uploads/profile-photos",
    express.static(path.resolve(process.cwd(), "uploads", "profile-photos"), {
      fallthrough: true,
      maxAge: "1h",
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader("Vary", "Origin");
    next();
  });
  app.use(cors(corsOpts));
  app.options("*", cors(corsOpts));

  if (stripeEnabled) {
    app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), asyncHandler(stripeWebhookHandler));
  }
  app.post("/api/paypal/webhook", express.raw({ type: "application/json" }), asyncHandler(paypalWebhookHandler));

  registerCoreMiddleware(app);
  const authGuard = authMiddleware();
  const launchGate = requireLaunchGate();
  const highTrust = requireHighTrust();
  const stepUp = requireStepUpVerification();
  const trackActivity = trackUserActivity();

  app.use(cookieParser() as any);
  app.use(
    "/v1/concierge/turn",
    authGuard,
    trackActivity,
    launchGate,
    requireMembership(),
    requireRcfaComplete(),
    stepUp,
    conciergeTurnRouter,
  );
  app.use(
    "/v1/concierge/profiler",
    authGuard,
    trackActivity,
    launchGate,
    requireMembership(),
    requireRcfaComplete(),
    stepUp,
    conciergeProfilerRouter,
  );

  if (enableCsrf) {
    const csrfProtection = csurf({
      cookie: {
        httpOnly: true,
        // SameSite "none" required for cross-site XHR with credentials.
        sameSite: "none",
        secure: true,
      },
    });

    const csrfExemptPaths = new Set<string>([
      // Proof-bearing native endpoints do not use browser cookies.
      "/v1/auth/native/exchange",
      "/v1/auth/native/refresh",
      "/v1/auth/native/logout",
      "/v1/email-preferences/unsubscribe",
      "/v1/launch/geo-check",
      "/v1/launch/waitlist",
      "/v1/invites/validate",
      "/v1/verification/phone/start",
      "/v1/verification/phone/check",
      "/api/identity/selfie/upload",
      "/api/identity/id-age-check/upload",
      "/api/identity/phone/start",
      "/api/identity/phone/check",
      "/api/identity/chemistry/session",
      "/v1/idv/analyze",
    ]);
    const normalizePath = (value: string) => value.replace(/\/+$/, "");
    app.use((req, res, next) => {
      const normalizedPath = normalizePath(req.path);
      if (
        csrfExemptPaths.has(normalizedPath) ||
        hasBearerAuthorization(req) ||
        normalizedPath.startsWith("/api/identity/chemistry/session/")
      ) {
        return next();
      }
      return (csrfProtection as any)(req, res, next);
    });
  }

  const commitSha = process.env.RENDER_GIT_COMMIT || process.env.GIT_SHA || process.env.COMMIT_SHA || null;
  app.use((_req, res, next) => {
    if (commitSha) {
      res.setHeader("X-Commit-Sha", commitSha);
    }
    next();
  });

  app.get("/v1/meta", (_req: Request, res: Response) => {
    res.json({ ok: true, commitSha });
  });

  // Unauthenticated meta endpoint for uptime/deploy verification.
  app.get("/health/meta", (_req: Request, res: Response) => {
    res.json({ ok: true, commitSha });
  });

  // Keep "/" publicly readable so platform probes don't get 401 noise.
  app.get("/", (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: "duet-backend",
      readiness: true,
      commitSha,
    });
  });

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
  app.use("/healthz", health);
  app.use("/v1/auth/native", nativeAuthRouter);
  app.use("/v1/auth", auth);
  mountEmailRoutes(app);
  app.use("/v1/launch", launch);
  app.use("/onboarding", authGuard, trackActivity, launchGate, onboarding);
  app.use("/v1/onboarding", authGuard, trackActivity, launchGate, onboarding);
  app.use("/v1/invites", invites);
  app.use("/v1/verify", verify);
  app.use("/v1/photos", authGuard, trackActivity, photos);
  app.use("/v1/calendar", calendarPublic);
  app.use("/v1/calendar", authGuard, trackActivity, calendar);
  app.use("/v1/referrals", authGuard, trackActivity, referrals);
  app.use("/v1/intake", authGuard, trackActivity, launchGate, intake);
  app.use("/v1/geo", geo);
  app.use("/agent", authGuard, trackActivity, agentRouter);
  app.use("/v1/agent", authGuard, trackActivity, agentRouter);
  app.use(
    "/v1/concierge",
    authGuard,
    trackActivity,
    launchGate,
    requireMembership(),
    requireRcfaComplete(),
    stepUp,
    concierge,
  );
  app.use(
    "/v1/matches",
    authGuard,
    trackActivity,
    launchGate,
    requireRcfaComplete(),
    stepUp,
    memberInteractionGuard,
    matches,
  );
  app.use("/v1/mobile", authGuard, mobileRouter);
  app.use("/v1/member-blocks", authGuard, memberBlocksRouter);
  app.use("/v1/reports", authGuard, trackActivity, launchGate, reportsRouter);
  app.use("/v1/safety", authGuard, trackActivity, launchGate, safetySignals);
  app.use("/v1/verification", verification);
  // IDV is part of verification flow; do not gate behind launch/membership/step-up.
  app.use("/v1/idv", authGuard, trackActivity, idv);
  app.use("/v1/credentials", credentialsPublic);
  app.use("/v1/credentials", authGuard, trackActivity, launchGate, credentials);
  app.use("/v1/rcfa", authGuard, trackActivity, launchGate, rcfa);
  app.use("/v1/me", authGuard, trackActivity, launchGate, memberInteractionGuard, memberSettingsRouter, dateJourneyRouter, dashboardRouter);
  app.use("/v1/account", authGuard, trackActivity, accountDeletionRouter);
  app.use("/v1/account", authGuard, emailPreferencesRouter);
  app.use("/v1/email-preferences", emailUnsubscribeRouter);
  app.use("/v1", authGuard, trackActivity, launchGate, feedback);
  if (stripeEnabled) {
    app.use("/api/stripe", authGuard, trackActivity, launchGate, highTrust, stripe);
  }
  app.use("/api/paypal", authGuard, trackActivity, paypal);
  app.use("/api/stakes", authGuard, trackActivity, launchGate, requireMembership(), highTrust, stakes);
  app.use("/api/date-stakes", authGuard, trackActivity, launchGate, requireMembership(), highTrust, dateStakes);
  app.use("/api/identity", identityPublic);
  app.use("/api/identity", authGuard, trackActivity, identity);
  app.use("/api/admin", disableAdminResponseCaching, authGuard, trackActivity, adminRouter);
  app.use("/admin", disableAdminResponseCaching, authGuard, trackActivity, adminRouter);
  app.use("/", authGuard, trackActivity, meRouter);

  app.use(errorHandler(console));

  return app;
}
