import { Router } from "express";

import { asyncHandler } from "../middleware/errors";
import { validateBody, validateQuery } from "../middleware/validate";
import { rcfaCompatibilitySchema, rcfaStartSchema, rcfaSubmitSchema } from "../schemas/rcfa";
import { buildCompatibilityVector } from "../services/rcfa/compatibility";
import { getRcfaStatus, skipRcfa, startRcfaSession, submitRcfaResponse } from "../services/rcfa/session";
import { prisma } from "../db/prisma";
import { loadScoringKey } from "../services/rcfa/config";

export const router = Router();

router.post(
  "/start",
  validateBody(rcfaStartSchema),
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ ok: false, error: "unauthorized" });
      return;
    }
    const { form, language } = req.body as { form?: "QUICK" | "FULL"; language?: string };
    const session = await startRcfaSession(userId, form ?? "QUICK", language ?? "en");
    res.json({ ok: true, session });
  }),
);

router.post(
  "/submit",
  validateBody(rcfaSubmitSchema),
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ ok: false, error: "unauthorized" });
      return;
    }
    const { sessionId, itemId, response, responseTimeMs } = req.body as {
      sessionId: string;
      itemId: string;
      response: object;
      responseTimeMs?: number;
    };
    const session = await submitRcfaResponse(sessionId, itemId, response, responseTimeMs);
    res.json({ ok: true, session });
  }),
);

router.get(
  "/status",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ ok: false, error: "unauthorized" });
      return;
    }
    const status = await getRcfaStatus(userId);
    res.json({
      ok: true,
      latest: status.latest,
      session: status.session,
    });
  }),
);

router.post(
  "/skip",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ ok: false, error: "unauthorized" });
      return;
    }
    await skipRcfa(userId);
    res.json({ ok: true });
  }),
);

router.get(
  "/profile",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ ok: false, error: "unauthorized" });
      return;
    }
    const latest = await prisma.rcfaAssessmentResult.findFirst({
      where: { userId },
      orderBy: { completedAt: "desc" },
    });
    res.json({ ok: true, profile: latest?.profileSummary ?? null, validity: latest?.validityReport ?? null });
  }),
);

router.get(
  "/compatibility",
  validateQuery(rcfaCompatibilitySchema),
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ ok: false, error: "unauthorized" });
      return;
    }
    const { otherUserId } = req.query as { otherUserId: string };
    const [resultA, resultB] = await Promise.all([
      prisma.rcfaAssessmentResult.findFirst({ where: { userId }, orderBy: { completedAt: "desc" } }),
      prisma.rcfaAssessmentResult.findFirst({ where: { userId: otherUserId }, orderBy: { completedAt: "desc" } }),
    ]);
    if (!resultA || !resultB) {
      res.json({ ok: true, compatibility: null });
      return;
    }
    const scoringKey = loadScoringKey();
    const compatibility = buildCompatibilityVector(scoringKey, {
      userId,
      constructScores: resultA.constructScores as Record<string, any>,
      preferenceProfile: (resultA.preferenceProfile ?? {}) as Record<string, string | null>,
      validity: resultA.validityReport as any,
    }, {
      userId: otherUserId,
      constructScores: resultB.constructScores as Record<string, any>,
      preferenceProfile: (resultB.preferenceProfile ?? {}) as Record<string, string | null>,
      validity: resultB.validityReport as any,
    });
    res.json({ ok: true, compatibility });
  }),
);
