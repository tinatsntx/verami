import { Router } from "express";
import { z } from "zod";

import { prisma } from "../db/prisma";
import { AppError, asyncHandler } from "../middleware/errors";
import { validate } from "../middleware/validate";
import {
  assertAuthenticatedAccountEmail,
  requireAuthenticatedAccount,
} from "../services/authenticatedAccount";
import { emitMatchFeedbackRecorded } from "../services/domainEvents";
import { recordMatchRankingOutcomeForUsers } from "../services/matchOutcomeTracking";

const feedbackSchema = z
  .object({
    email: z.string().trim().min(1).email(),
    matchId: z.string().trim().min(1),
    action: z.enum(["more_like_this", "less_like_this", "hard_no"]),
  })
  .strict();

export const router = Router();

router.post("/feedback", validate(feedbackSchema), asyncHandler(async (req, res) => {
  const payload = req.body as z.infer<typeof feedbackSchema>;
  const user = await requireAuthenticatedAccount(req);
  assertAuthenticatedAccountEmail(user, payload.email);
  const normalizedEmail = user.email.toLowerCase();
  const requestId = (req as any).requestId ?? null;
  const outcomeType: Record<z.infer<typeof feedbackSchema>["action"], string> = {
    more_like_this: "match_feedback_positive",
    less_like_this: "match_feedback_negative",
    hard_no: "match_feedback_hard_no",
  };

  const match = await prisma.match.findFirst({
    where: {
      id: payload.matchId,
      OR: [{ a: user.id }, { b: user.id }],
    },
    select: { id: true },
  });
  if (!match) {
    throw new AppError(404, "NOT_FOUND", "Match not found.", { reason: "match_not_found" });
  }

  try {
    await prisma.matchFeedback.create({
      data: {
        email: normalizedEmail,
        matchId: payload.matchId,
        action: payload.action,
      },
    });

    await emitMatchFeedbackRecorded(prisma, {
      matchId: payload.matchId,
      userId: user.id,
      action: payload.action,
    });
    await recordMatchRankingOutcomeForUsers({
      userIds: [user.id],
      type: outcomeType[payload.action],
      meta: { matchId: payload.matchId, action: payload.action },
      requestId,
    });
    res.json({ ok: true });
  } catch (error) {
    console.error("feedback_create_failed", error);
    res.status(500).json({ ok: false, error: "feedback_store_failed" });
  }
}));
