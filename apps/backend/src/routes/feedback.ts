import { Router } from "express";
import { z } from "zod";

import { prisma } from "../db/prisma";
import { validate } from "../middleware/validate";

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

  try {
    await prisma.matchFeedback.create({
      data: {
        email: payload.email.toLowerCase(),
        matchId: payload.matchId,
        action: payload.action,
      },
    });
    res.json({ ok: true });
  } catch (error) {
    console.error("feedback_create_failed", error);
    res.status(500).json({ ok: false, error: "feedback_store_failed" });
  }
});
