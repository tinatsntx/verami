import { Prisma } from "../prismaClient";
import { Router } from "express";

import { AppError, asyncHandler } from "../middleware/errors";
import { validateBody, validateQuery } from "../middleware/validate";
import { rcfaCompatibilitySchema, rcfaStartSchema, rcfaSubmitSchema } from "../schemas/rcfa";
import { buildCompatibilityVector } from "../services/rcfa/compatibility";
import { getRcfaStatus, startRcfaSession, submitRcfaResponse } from "../services/rcfa/session";
import { prisma } from "../db/prisma";
import type { RcfaResponsePayload } from "../services/rcfa/types";

export const router = Router();

function isRcfaStorageError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2021") {
      const table = String(error.meta?.table ?? "").toLowerCase();
      return !table || table.includes("rcfa");
    }
    if (error.code === "P2022") {
      const column = String(error.meta?.column ?? "").toLowerCase();
      return !column || column.includes("rcfa");
    }
  }
  return false;
}

function isRcfaConfigError(error: unknown): boolean {
  const message =
    typeof (error as { message?: unknown })?.message === "string"
      ? ((error as { message?: string }).message as string)
      : "";
  return message.includes("[rcfa]");
}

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
    try {
      const session = await startRcfaSession(userId, form ?? "QUICK", language ?? "en");
      res.json({ ok: true, session });
    } catch (error) {
      if (isRcfaConfigError(error)) {
        throw new AppError(503, "RCFA_UNAVAILABLE", "RCFA is temporarily unavailable. Please try again shortly.", {
          reason: "rcfa_config_missing",
          retryable: true,
        });
      }
      throw error;
    }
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
      response: RcfaResponsePayload;
      responseTimeMs?: number;
    };
    try {
      const session = await submitRcfaResponse(
        userId,
        sessionId,
        itemId,
        response as RcfaResponsePayload,
        responseTimeMs,
      );
      res.json({ ok: true, session });
    } catch (error) {
      if ((error as Error)?.message === "RCFA session not found") {
        throw new AppError(404, "NOT_FOUND", "RCFA session not found.", {
          reason: "rcfa_session_not_found",
        });
      }
      throw error;
    }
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

router.get(
  "/profile",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      res.status(401).json({ ok: false, error: "unauthorized" });
      return;
    }
    try {
      const latest = await prisma.rcfaAssessmentResult.findFirst({
        where: { userId },
        orderBy: { completedAt: "desc" },
      });
      res.json({ ok: true, profile: latest?.profileSummary ?? null, validity: latest?.validityReport ?? null });
    } catch (error) {
      if (isRcfaStorageError(error)) {
        res.json({ ok: true, profile: null, validity: null });
        return;
      }
      throw error;
    }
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
    try {
      const match = await prisma.match.findFirst({
        where: {
          OR: [
            { a: userId, b: otherUserId },
            { a: otherUserId, b: userId },
          ],
        },
        select: { id: true },
      });
      if (!match) {
        throw new AppError(404, "NOT_FOUND", "Match not found.", {
          reason: "match_not_found",
        });
      }
      const [resultA, resultB] = await Promise.all([
        prisma.rcfaAssessmentResult.findFirst({ where: { userId }, orderBy: { completedAt: "desc" } }),
        prisma.rcfaAssessmentResult.findFirst({ where: { userId: otherUserId }, orderBy: { completedAt: "desc" } }),
      ]);
      if (!resultA || !resultB) {
        res.json({ ok: true, compatibility: null });
        return;
      }
      const compatibility = buildCompatibilityVector(
        {
          userId,
          constructScores: resultA.constructScores as Record<string, any>,
          preferenceProfile: (resultA.preferenceProfile ?? {}) as Record<string, string | null>,
          validity: resultA.validityReport as any,
        },
        {
          userId: otherUserId,
          constructScores: resultB.constructScores as Record<string, any>,
          preferenceProfile: (resultB.preferenceProfile ?? {}) as Record<string, string | null>,
          validity: resultB.validityReport as any,
        },
      );
      res.json({
        ok: true,
        compatibility: {
          vector: compatibility.vector,
          foundationalFit: compatibility.foundationalFit,
        },
      });
    } catch (error) {
      if (isRcfaStorageError(error)) {
        res.json({ ok: true, compatibility: null });
        return;
      }
      throw error;
    }
  }),
);
