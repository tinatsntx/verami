import { ModerationEventType } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth";
import { adminAuthMiddleware } from "../middleware/adminAuth";
import { requireFlag } from "../middleware/requireFlag";
import { processModerationEvent } from "../services/moderationService";
import { getRiskSummary } from "../services/riskService";
import { blockUser, unblockUser } from "../services/blockService";

const router = Router();

const moderationSchema = z.object({
  userId: z.string().optional(),
  type: z.nativeEnum(ModerationEventType),
  text: z.string().max(2000).optional(),
  imageLabels: z.array(z.string().max(120)).optional(),
  contentRef: z.string().max(200).optional(),
  acknowledged: z.boolean().optional(),
  manualScore: z.number().min(0).max(1).optional()
});

const blockSchema = z.object({
  targetUserId: z.string(),
  reason: z.string().max(280).optional()
});

router.use(authMiddleware);

router.post("/moderation/events", requireFlag("ai_guardrails_v1"), async (req, res, next) => {
  try {
    const payload = moderationSchema.parse(req.body);
    const userId = payload.userId ?? req.user!.sub;
    if (userId !== req.user!.sub || payload.manualScore !== undefined) {
      let operatorAuthorized = false;
      adminAuthMiddleware(req, res, () => { operatorAuthorized = true; });
      if (!operatorAuthorized) return;
    }
    const decision = await processModerationEvent({
      userId,
      reporterId: req.user!.sub,
      type: payload.type,
      text: payload.text,
      imageLabels: payload.imageLabels,
      contentRef: payload.contentRef,
      acknowledged: payload.acknowledged,
      manualScore: payload.manualScore
    });
    res.status(201).json({ data: decision });
  } catch (error) {
    next(error);
  }
});

router.get("/risk/:userId", requireFlag("ai_guardrails_v1"), async (req, res) => {
  if (req.params.userId !== req.user!.sub) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const summary = await getRiskSummary(req.params.userId);
  res.json({ data: summary });
});

router.post("/moderation/block", requireFlag("ai_guardrails_v1"), async (req, res, next) => {
  try {
    const payload = blockSchema.parse(req.body);
    const result = await blockUser(req.user!.sub, payload.targetUserId, payload.reason);
    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
});

router.delete("/moderation/block/:targetUserId", requireFlag("ai_guardrails_v1"), async (req, res, next) => {
  try {
    const result = await unblockUser(req.user!.sub, req.params.targetUserId);
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
});

export default router;
