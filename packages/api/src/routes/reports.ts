import { Router } from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth";
import { createReport } from "../services/reportService";

const router = Router();

const reportSchema = z.object({
  subjectUserId: z.string().optional(),
  callId: z.string().optional(),
  reason: z.string().min(3).max(280),
  notes: z.string().max(500).optional()
});

router.use(authMiddleware);

router.post("/reports", async (req, res, next) => {
  try {
    const body = reportSchema.parse(req.body);
    const report = await createReport({
      reporterId: req.user!.sub,
      subjectUserId: body.subjectUserId,
      callId: body.callId,
      reason: body.reason,
      notes: body.notes
    });
    res.status(201).json({ data: report });
  } catch (error) {
    next(error);
  }
});

export default router;
