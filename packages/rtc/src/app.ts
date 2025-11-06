import express from "express";
import helmet from "helmet";

export function createRtcApp() {
  const app = express();
  app.use(helmet());
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "rtc" });
  });

  app.post("/rtc/token", (_req, res) => {
    res.status(200).json({ token: "stub-token", expiresIn: 3600 });
  });

  return app;
}
