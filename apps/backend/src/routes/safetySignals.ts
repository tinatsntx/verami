import { Router } from "express";
import { z } from "zod";

import { prisma } from "../db/prisma";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/errors";

export const router = Router();

const feedbackSchema = z
  .object({
    action: z.enum(["dispute"]).default("dispute"),
    notes: z.string().trim().max(500).optional()
  })
  .strict();

router.post(
  "/signals/:signalId/feedback",
  validate(feedbackSchema),
  asyncHandler(async (req, res) => {
    const signalId = req.params.signalId;
    const userId = req.user!.id;
    const payload = req.body as z.infer<typeof feedbackSchema>;

    const signal = await prisma.moderationSignal.findUnique({
      where: { id: signalId },
      select: { id: true, userId: true, kind: true, context: true }
    });

    if (!signal) {
      res.status(404).json({ ok: false, error: "signal_not_found" });
      return;
    }

    if (signal.userId !== userId) {
      res.status(403).json({ ok: false, error: "signal_not_owned" });
      return;
    }

    await prisma.moderationSignalFeedback.create({
      data: {
        signalId: signal.id,
        userId,
        action: payload.action,
        context: {
          notes: payload.notes ?? null
        }
      }
    });

    console.info(
      JSON.stringify({
        event: "moderation_signal.feedback",
        requestId: (req as any).requestId,
        signalId: signal.id,
        userId,
        action: payload.action
      })
    );

    const nextContext = {
      ...(typeof signal.context === "object" && signal.context ? (signal.context as Record<string, unknown>) : {}),
      disputed: true,
      disputedAt: new Date().toISOString()
    };

    await prisma.moderationSignal.update({
      where: { id: signal.id },
      data: { context: nextContext }
    });

    if (signal.kind === "job_solicitation") {
      const state = await prisma.user.findUnique({
        where: { id: userId },
        select: { solicitationStrikes: true, lastSolicitationAt: true }
      });
      if (state && (state.solicitationStrikes ?? 0) > 0) {
        const nextStrikes = Math.max(0, (state.solicitationStrikes ?? 0) - 1);
        await prisma.user.update({
          where: { id: userId },
          data: {
            solicitationStrikes: nextStrikes,
            lastSolicitationAt: nextStrikes === 0 ? null : state.lastSolicitationAt
          }
        });
      }
    }

    res.json({ ok: true });
  })
);
