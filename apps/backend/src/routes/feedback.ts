import { Router } from "express";
import { z } from "zod";

import { getMatchRankingExperimentKey } from "../config/flags";
import { prisma } from "../db/prisma";
import { validate } from "../middleware/validate";
import { recordExperimentOutcome, resolveExperimentContext } from "../services/experimentService";

const feedbackSchema = z
  .object({
    email: z.string().trim().min(1).email(),
    matchId: z.string().trim().min(1),
    action: z.enum(["more_like_this", "less_like_this", "hard_no"]),
  })
  .strict();

export const router = Router();

router.post("/feedback", validate(feedbackSchema), async (req, res) => {
  const payload = req.body as z.infer<typeof feedbackSchema>;
  const normalizedEmail = payload.email.toLowerCase();
  const requestId = (req as any).requestId ?? null;
  const outcomeType: Record<z.infer<typeof feedbackSchema>["action"], string> = {
    more_like_this: "match_feedback_positive",
    less_like_this: "match_feedback_negative",
    hard_no: "match_feedback_hard_no",
  };

  try {
    const user = await prisma.user
      .findUnique({ where: { email: normalizedEmail }, select: { id: true } })
      .catch(() => null);
    await prisma.matchFeedback.create({
      data: {
        email: normalizedEmail,
        matchId: payload.matchId,
        action: payload.action,
      },
    });

    if (user?.id) {
      const experimentKey = getMatchRankingExperimentKey();
      const experiment = await resolveExperimentContext({ userId: user.id, key: experimentKey, requestId });
      await recordExperimentOutcome({
        experimentId: experiment.experimentId,
        userId: user.id,
        variant: experiment.variant,
        type: outcomeType[payload.action],
        meta: { matchId: payload.matchId },
        requestId,
      });
    }
    res.json({ ok: true });
  } catch (error) {
    console.error("feedback_create_failed", error);
    res.status(500).json({ ok: false, error: "feedback_store_failed" });
  }
});
