import { Router } from "express";
import { metrics } from "@opentelemetry/api";
import { flagsService } from "../services/flagsService";

const router = Router();
const meter = metrics.getMeter("verami-api");
const fetchCounter = meter.createCounter("flags.fetch.counter", {
  description: "Counts feature flag fetches"
});

router.get("/flags", async (_req, res) => {
  fetchCounter.add(1);
  const flags = await flagsService.list();
  res.json({ data: flags });
});

export default router;
