import express, { type ErrorRequestHandler } from "express";
import { isSensitiveExportDownloadPath, sanitizeRequestPath } from "./lib/requestPath";
import cors from "cors";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import healthRouter from "./routes/health";
import flagsRouter from "./routes/flags";
import openingMovesRouter from "./routes/openingMoves";
import matchesRouter from "./routes/matches";
import profilesRouter from "./routes/profiles";
import voiceCallsRouter from "./routes/voiceCalls";
import reportsRouter from "./routes/reports";
import verificationRouter from "./routes/verification";
import idvRouter from "./routes/idv";
import proxyRouter from "./routes/proxy";
import moderationRouter from "./routes/moderation";
import launchRouter from "./routes/launch";
import { openApiDocument } from "./openapi/spec";
import { env } from "./config/env";
import { createLogger } from "./lib/logger";
import { redactRequestMiddleware } from "./middleware/redact";
import { sloMiddleware } from "./middleware/slo";
import { requestLogger } from "./middleware/requestLogger";
import conciergeSmsRouter from "./routes/conciergeSms";
import conciergeTemplatesRouter from "./routes/conciergeTemplates";
import twilioSmsWebhookRouter from "./routes/webhooksTwilioSms";
import privacyRouter from "./routes/privacy";
import accountDeletionRouter from "./routes/accountDeletion";
import adminDeletionRouter from "./routes/adminDeletion";
import { buildCorsOptions } from "./config/cors";
import { LEGACY_BACKEND_GUARDRAIL_MESSAGE } from "./routes/legacyRouteInventory";
import { registerRetiredMemberRouteGuards } from "./routes/retiredMemberRoutes";

const logger = createLogger("verami-api");

const app = express();

export function createApp() {
  app.use(requestLogger());
  app.use(helmet());
  app.use(cors(buildCorsOptions()));
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  app.use(redactRequestMiddleware);
  app.use(sloMiddleware);
  app.use((_req, res, next) => {
    res.setHeader("X-Verami-Canonical-Backend", "apps/backend");
    res.setHeader("X-Verami-Legacy-Backend", "packages/api");
    res.setHeader("X-Verami-Backend-Guardrail", LEGACY_BACKEND_GUARDRAIL_MESSAGE);
    next();
  });

  app.get("/", (_req, res) => res.status(200).send("Verami API OK"));
  app.get("/health", (_req, res) =>
    res.json({
      ok: true,
      service: "verami-api",
      gitSha: process.env.GIT_SHA || process.env.COMMIT_SHA || undefined,
      timestamp: new Date().toISOString()
    })
  );
  app.post("/webhooks/ping", (req, res) => {
    logger.info({ method: req.method, path: req.path }, "[PING]");
    res.status(200).send("ok");
  });
  app.use("/", twilioSmsWebhookRouter as unknown as express.RequestHandler);
  app.post("/webhooks/twilio/voice", (req, res) => {
    logger.info({ method: req.method, path: req.path }, "[TWILIO VOICE INBOUND]");
    res
      .type("text/xml")
      .status(200)
      .send('<Response><Say voice="alice">Hello from Verami!</Say></Response>');
  });

  registerRetiredMemberRouteGuards(app);

  app.use("/health", healthRouter as unknown as express.RequestHandler);
  app.use("/flags", flagsRouter as unknown as express.RequestHandler);
  app.use("/", launchRouter as unknown as express.RequestHandler);
  app.use("/", openingMovesRouter as unknown as express.RequestHandler);
  app.use("/", matchesRouter as unknown as express.RequestHandler);
  app.use("/v1", matchesRouter as unknown as express.RequestHandler);
 	app.use("/", profilesRouter as unknown as express.RequestHandler);
  app.use("/", voiceCallsRouter as unknown as express.RequestHandler);
  app.use("/", reportsRouter as unknown as express.RequestHandler);
  app.use("/", verificationRouter as unknown as express.RequestHandler);
  app.use("/v1", idvRouter as unknown as express.RequestHandler);
  app.use("/", proxyRouter as unknown as express.RequestHandler);
  app.use("/", moderationRouter as unknown as express.RequestHandler);
  app.use("/", privacyRouter as unknown as express.RequestHandler);
  app.use("/", conciergeSmsRouter as unknown as express.RequestHandler);
  app.use("/", conciergeTemplatesRouter as unknown as express.RequestHandler);
  app.use("/", accountDeletionRouter as unknown as express.RequestHandler);
  app.use("/", adminDeletionRouter as unknown as express.RequestHandler);

  if (env.ENABLE_SWAGGER_UI) {
    const swaggerHandlers = Array.isArray(swaggerUi.serve) ? swaggerUi.serve : [swaggerUi.serve];
    app.use("/docs", ...(swaggerHandlers as unknown as express.RequestHandler[]), swaggerUi.setup(openApiDocument) as unknown as express.RequestHandler);
  }

  const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
    const path = req.originalUrl || req.path || req.url;
    const sensitiveDownload = isSensitiveExportDownloadPath(path);
    logger.error(
      {
        err: sensitiveDownload ? undefined : err,
        path: sanitizeRequestPath(path),
        method: req.method,
        body: sensitiveDownload ? undefined : req.redactedBody,
        requestId: (req as any).requestId
      },
      "Unhandled error"
    );
    res.status(500).json({ error: "Internal server error" });
  };

  app.use(errorHandler);

  app.use((_req, res) => res.status(404).send("not found"));

  return app;
}
