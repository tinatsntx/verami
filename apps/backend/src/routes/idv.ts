import { Router } from "express";
import { z } from "zod";

import { asyncHandler } from "../middleware/errors";
import { validateBody } from "../middleware/validate";
import { MockIdvProvider, type CaptureBundle } from "@verami/idv";

export const router = Router();

const EMBEDDING_MAX = 8192;
const CHALLENGE_MAX = 100;

const documentCaptureSchema = z.object({
  mrz: z.string().min(1).max(5000),
  frontQuality: z.number().min(0).max(1),
  backQuality: z.number().min(0).max(1),
  screenshotConfidence: z.number().min(0).max(1),
  printScanConfidence: z.number().min(0).max(1),
  docEmbedding: z.array(z.number()).min(1).max(EMBEDDING_MAX),
  nfcVerified: z.boolean().optional(),
});

const selfieCaptureSchema = z.object({
  embedding: z.array(z.number()).min(1).max(EMBEDDING_MAX),
  passiveLiveness: z.number().min(0).max(1),
  activeLiveness: z.number().min(0).max(1),
});

const analyzeSchema = z.object({
  document: documentCaptureSchema,
  selfie: selfieCaptureSchema,
  challengeResponses: z.array(z.string().max(500)).max(CHALLENGE_MAX),
});

router.post(
  "/analyze",
  validateBody(analyzeSchema),
  asyncHandler(async (req, res) => {
    const captures = req.body as CaptureBundle;

    const provider = new MockIdvProvider();
    const result = await provider.analyze(captures);

    res.json({ ok: true, result });
  }),
);
