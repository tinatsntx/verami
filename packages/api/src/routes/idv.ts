import { Router } from "express";
import { z } from "zod";

import { authMiddleware } from "../middleware/auth";
import { requireFlag } from "../middleware/requireFlag";
import { rateLimit } from "../middleware/rateLimit";
import { env } from "../config/env";

import { MockIdvProvider } from "@verami/idv";

const router = Router();
const provider = new MockIdvProvider();

const limiter = rateLimit({
  name: "idv-analyze",
  limit: env.RATE_LIMIT_VERIFICATION_PER_MINUTE,
  windowMs: 60_000
});

// Keep in sync with packages/idv validation constraints.
const score01 = z.number().min(0).max(1);
const embedding = z.array(z.number().finite()).min(1).max(2048);

const captureBundleSchema = z.object({
  document: z.object({
    mrz: z.string().min(1).max(256),
    frontQuality: score01,
    backQuality: score01,
    screenshotConfidence: score01,
    printScanConfidence: score01,
    docEmbedding: embedding,
    nfcVerified: z.boolean().optional()
  }),
  selfie: z.object({
    embedding,
    passiveLiveness: score01,
    activeLiveness: score01
  }),
  challengeResponses: z.array(z.string().max(256)).max(32).default([])
});

router.post(
  "/idv/analyze",
  authMiddleware,
  limiter,
  requireFlag("ai_only_idv_v1"),
  async (req, res, next) => {
    try {
      const parse = captureBundleSchema.safeParse(req.body);
      if (!parse.success) {
        return res.status(400).json({ error: "invalid_request", details: parse.error.flatten() });
      }

      const result = await provider.analyze(parse.data);
      return res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
