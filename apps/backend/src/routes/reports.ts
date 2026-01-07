import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma";
import { authMiddleware } from "../middleware/auth";
import { validate } from "../middleware/validate";

const router = Router();

const reportSchema = z
  .object({
    targetType: z.enum(["profile", "message"]),
    targetId: z.string().min(1),
    reason: z.string().min(3).max(280),
    details: z.string().max(500).optional()
  })
  .strict();

router.post("/", authMiddleware(), validate(reportSchema), async (req, res) => {
  const payload = req.body as z.infer<typeof reportSchema>;
  const reporterId = req.user!.id;

  let reportedUserId: string | null = null;
  let metadata: Record<string, unknown> = { targetType: payload.targetType, targetId: payload.targetId };

  if (payload.targetType === "profile") {
    reportedUserId = payload.targetId;
  } else if (payload.targetType === "message") {
    const message = await prisma.matchMessage.findUnique({
      where: { id: payload.targetId },
      select: { senderId: true, matchId: true }
    });
    if (!message) {
      res.status(404).json({ ok: false, error: "message_not_found" });
      return;
    }
    reportedUserId = message.senderId;
    metadata = { ...metadata, matchId: message.matchId };
  }

  const report = await prisma.report.create({
    data: {
      reporter: reporterId,
      reported: reportedUserId,
      reason: payload.reason.trim(),
      metadata: {
        ...metadata,
        details: payload.details?.trim() || undefined
      }
    },
    select: { id: true }
  });

  res.status(201).json({ ok: true, reportId: report.id });
});

export { router as reportsRouter };
