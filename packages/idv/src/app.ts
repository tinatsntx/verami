import express from "express";
import helmet from "helmet";

export function createIdvApp() {
  const app = express();
  app.use(helmet());
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "idv" });
  });

  app.post("/idv/consent", (_req, res) => {
    res.status(202).json({ status: "accepted", note: "AI-only IDV placeholder" });
  });

  return app;
}
