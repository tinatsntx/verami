import { Router, type RequestHandler } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../db/prisma";
import { authMiddleware } from "../middleware/auth";
import { validate } from "../middleware/validate";

const router = Router();
const reportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const request = req as { user?: { id?: string }; ip?: string | undefined };
    return request.user?.id ? `user:${request.user.id}` : ipKeyGenerator(request.ip ?? "unknown");
  },
}) as unknown as RequestHandler;

const reportSchema = z
  .object({
    targetType: z.enum(["profile", "message"]),
    targetId: z.string().min(1),
    reason: z.string().min(3).max(280),
    details: z.string().max(500).optional()
  })
  .strict();

router.post("/", reportLimiter, authMiddleware(), validate(reportSchema), async (req, res) => {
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
