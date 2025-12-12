import { Router } from "express";
import { metrics } from "@opentelemetry/api";
import { flagsService } from "../services/flagsService";

const router = Router();

const meter = metrics.getMeter("verami-api");
const healthCheckCounter = meter.createCounter("app.health_check.counter", {
  description: "Counts health checks"
});

router.get("/", async (_req, res) => {
  healthCheckCounter.add(1);
  const flags = await flagsService.list();
  res.json({
    ok: true,
    service: "verami-api",
    gitSha: process.env.GIT_SHA || process.env.COMMIT_SHA || undefined,
    timestamp: new Date().toISOString(),
    flagsSeeded: flags.length > 0
  });
});

export default router;
