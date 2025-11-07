import { Router } from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth";
import { requireFlag } from "../middleware/requireFlag";
import {
  completeVerificationSession,
  createVerificationSession,
  getVerificationSession
} from "../services/verificationService";
import fs from "node:fs";
import path from "node:path";

const router = Router();

const sessionRequestSchema = z.object({
  regionCode: z.string().length(2),
  consentVersion: z.string().min(1)
});

const completionSchema = z.object({
  document: z.object({
    mrz: z.string().min(10),
    frontQuality: z.number().min(0).max(1),
    backQuality: z.number().min(0).max(1),
    screenshotConfidence: z.number().min(0).max(1),
    printScanConfidence: z.number().min(0).max(1),
    docEmbedding: z.array(z.number()).min(8),
    nfcVerified: z.boolean().optional()
  }),
  selfie: z.object({
    embedding: z.array(z.number()).min(8),
    passiveLiveness: z.number().min(0).max(1),
    activeLiveness: z.number().min(0).max(1)
  }),
  challengeResponses: z.array(z.string()).min(1)
});

router.post(
  "/verification/sessions",
  authMiddleware,
  requireFlag("ai_only_idv_v1"),
  async (req, res, next) => {
    try {
      const body = sessionRequestSchema.parse(req.body);
      const session = await createVerificationSession({
        userId: req.user!.sub,
        regionCode: body.regionCode,
        consentVersion: body.consentVersion
      });
      res.status(201).json({ data: session });
    } catch (error) {
      next(error);
    }
  }
);

router.post(
  "/verification/sessions/:id/complete",
  authMiddleware,
  requireFlag("ai_only_idv_v1"),
  async (req, res, next) => {
    try {
      const body = completionSchema.parse(req.body);
      const result = await completeVerificationSession({
        sessionId: req.params.id,
        userId: req.user!.sub,
        payload: body
      });
      res.json({ data: result });
    } catch (error) {
      next(error);
    }
  }
);

router.get("/verification/sessions/:id", authMiddleware, async (req, res, next) => {
  try {
    const session = await getVerificationSession(req.params.id);
    if (!session) return res.status(404).json({ error: "Not found" });
    res.json({ data: session });
  } catch (error) {
    next(error);
  }
});

let cachedNotice: string | null = null;

router.get("/legal/biometric-verification-notice", (_req, res, next) => {
  try {
    if (!cachedNotice) {
      const noticePath = path.join(process.cwd(), "docs", "legal", "biometric-verification-notice.md");
      cachedNotice = fs.readFileSync(noticePath, "utf-8");
    }
    res.type("text/markdown").send(cachedNotice);
  } catch (error) {
    next(error);
  }
});

export default router;
