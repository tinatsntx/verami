import express from "express";
import helmet from "helmet";
import { z } from "zod";

import { MockIdvProvider } from "./plugins/mockProvider";
import { captureBundleSchema } from "./validation";
import { HttpError } from "./errors";

export function createIdvApp() {
  const app = express();

  app.use(helmet());
  app.use(express.json({ limit: "256kb" }));

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "idv" });
  });

  app.post("/idv/consent", (_req, res) => {
    res.status(202).json({ status: "accepted", note: "AI-only IDV placeholder" });
  });

  // Temporary / dev endpoint: performs IDV scoring using the mock provider.
  // NOTE: The authoritative external contract is documented as /v1/idv/analyze in openapi.yaml.
  async function handleAnalyze(req: express.Request, res: express.Response, next: express.NextFunction) {
    try {
      const parse = captureBundleSchema.safeParse(req.body);
      if (!parse.success) {
        return res.status(400).json({
          error: "invalid_request",
          details: parse.error.flatten()
        });
      }

      const provider = new MockIdvProvider();
      const result = await provider.analyze(parse.data);
      return res.json(result);
    } catch (err) {
      next(err);
    }
  }

  // Preferred versioned path
  app.post("/v1/idv/analyze", handleAnalyze);
  // Back-compat (older callers)
  app.post("/idv/analyze", handleAnalyze);

  // Central error handler
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.code ?? "error", message: err.message });
    }

    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "invalid_request", details: err.flatten() });
    }

    // eslint-disable-next-line no-console
    console.error("Unhandled IDV error", err);
    return res.status(500).json({ error: "internal_error" });
  });

  return app;
}
