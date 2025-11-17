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
import { rateLimit } from "../middleware/rateLimit";
import { env } from "../config/env";

const router = Router();
const verificationLimiter = rateLimit({
  name: "verification",
  limit: env.RATE_LIMIT_VERIFICATION_PER_MINUTE,
  windowMs: 60_000
});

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
  verificationLimiter,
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
  verificationLimiter,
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

router.get("/verification/sessions/:id", authMiddleware, verificationLimiter, async (req, res, next) => {
  try {
    const session = await getVerificationSession(req.params.id);
    if (!session) return res.status(404).json({ error: "Not found" });
    res.json({ data: session });
  } catch (error) {
    next(error);
  }
});

let cachedNotice: string | null = null;
const noticeCandidates = [
  path.join(process.cwd(), "apps", "mobile", "src", "content", "legal", "biometric_verification_notice.md"),
  path.join(process.cwd(), "docs", "legal", "biometric-verification-notice.md")
];

function getBiometricNotice() {
  if (cachedNotice) return cachedNotice;
  for (const candidate of noticeCandidates) {
    if (fs.existsSync(candidate)) {
      cachedNotice = fs.readFileSync(candidate, "utf-8");
      return cachedNotice;
    }
  }
  throw new Error("Biometric notice file not found");
}

router.get("/legal/biometric-verification-notice", (_req, res, next) => {
  try {
    res.type("text/markdown").send(getBiometricNotice());
  } catch (error) {
    next(error);
  }
});

export default router;
