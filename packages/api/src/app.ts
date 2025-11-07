import express, { type ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import pino from "pino";
import healthRouter from "./routes/health";
import flagsRouter from "./routes/flags";
import openingMovesRouter from "./routes/openingMoves";
import matchesRouter from "./routes/matches";
import profilesRouter from "./routes/profiles";
import voiceCallsRouter from "./routes/voiceCalls";
import reportsRouter from "./routes/reports";
import verificationRouter from "./routes/verification";
import proxyRouter from "./routes/proxy";
import moderationRouter from "./routes/moderation";
import { openApiDocument } from "./openapi/spec";
import { env } from "./config/env";

const logger = pino({ name: "verami-api" });

export function createApp() {
  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json());

  app.use("/health", healthRouter as unknown as express.RequestHandler);
  app.use("/flags", flagsRouter as unknown as express.RequestHandler);
  app.use("/", openingMovesRouter as unknown as express.RequestHandler);
  app.use("/", matchesRouter as unknown as express.RequestHandler);
  app.use("/", profilesRouter as unknown as express.RequestHandler);
  app.use("/", voiceCallsRouter as unknown as express.RequestHandler);
  app.use("/", reportsRouter as unknown as express.RequestHandler);
  app.use("/", verificationRouter as unknown as express.RequestHandler);
  app.use("/", proxyRouter as unknown as express.RequestHandler);
  app.use("/", moderationRouter as unknown as express.RequestHandler);

  if (env.ENABLE_SWAGGER_UI) {
    const swaggerHandlers = Array.isArray(swaggerUi.serve) ? swaggerUi.serve : [swaggerUi.serve];
    app.use("/docs", ...(swaggerHandlers as unknown as express.RequestHandler[]), swaggerUi.setup(openApiDocument) as unknown as express.RequestHandler);
  }

  app.get("/", (_req, res) => res.redirect("/docs"));

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    logger.error(err, "Unhandled error");
    res.status(500).json({ error: "Internal server error" });
  };

  app.use(errorHandler);

  return app;
}
