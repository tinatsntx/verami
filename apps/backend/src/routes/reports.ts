import { Router, type RequestHandler } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../db/prisma";
import { authMiddleware } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/errors";
import { createModerationCaseFromReport } from "../services/moderationCases";

const router = Router();
export const reportRateLimitKey = (req: { user?: { id?: string }; ip?: string | undefined }) =>
  req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip ?? "unknown");

const reportLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => reportRateLimitKey(req as { user?: { id?: string }; ip?: string | undefined }),
}) as unknown as RequestHandler;

const reportSchema = z
  .object({
    targetType: z.enum(["profile", "message"]),
    targetId: z.string().min(1),
    reason: z.string().min(3).max(280),
    details: z.string().max(500).optional()
  })
  .strict();

const profileTargetIdSchema = z.string().uuid();

function buildReportReference(reportId: string): string {
  return `RPT-${reportId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

router.post("/", authMiddleware(), reportLimiter, validate(reportSchema), asyncHandler(async (req, res) => {
  const payload = req.body as z.infer<typeof reportSchema>;
  const reporterId = req.user!.id;

  let reportedUserId: string | null = null;
  let metadata: Record<string, unknown> = { targetType: payload.targetType, targetId: payload.targetId };

  if (payload.targetType === "profile") {
    const reportedUser = profileTargetIdSchema.safeParse(payload.targetId).success
      ? await prisma.user.findUnique({ where: { id: payload.targetId }, select: { id: true } })
      : null;
    reportedUserId = reportedUser?.id ?? null;
  } else if (payload.targetType === "message") {
    const message = await prisma.matchMessage.findUnique({
      where: { id: payload.targetId },
      select: {
        senderId: true,
        matchId: true,
        match: { select: { a: true, b: true } },
      }
    });
    if (!message || (message.match.a !== reporterId && message.match.b !== reporterId)) {
      res.status(404).json({ ok: false, error: "message_not_found" });
      return;
    }
    reportedUserId = message.senderId;
    metadata = { ...metadata, matchId: message.matchId };
  }

  if (!reportedUserId) {
    res.status(404).json({ ok: false, error: "report_target_not_found" });
    return;
  }

  const report = await createModerationCaseFromReport({
    reporterUserId: reporterId,
    subjectUserId: reportedUserId,
    targetType: payload.targetType,
    targetId: payload.targetId,
    reason: payload.reason.trim(),
    details: payload.details?.trim() || null,
    metadata,
  });

  res.status(201).json({
    ok: true,
    reportId: report.reportId,
    caseId: report.caseId,
    severity: report.severity,
    reference: buildReportReference(report.reportId),
    message: "Thanks. We logged your report and our team can review it.",
  });
}));

export { router as reportsRouter };
