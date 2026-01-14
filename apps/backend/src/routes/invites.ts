import { Router, type RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { asyncHandler } from "../middleware/errors";
import { consumeInviteToken, validateInviteToken } from "../services/inviteService";
import { optionalAuthMiddleware } from "../middleware/auth";

export const router = Router();
router.use(optionalAuthMiddleware());

const inviteAttemptLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
}) as unknown as RequestHandler;

const tokenSchema = z
  .object({
    token: z.string().trim().min(6),
  })
  .strict();

const consumeSchema = z
  .object({
    token: z.string().trim().min(6),
    userId: z.string().uuid(),
  })
  .strict();

router.post(
  "/validate",
  inviteAttemptLimiter,
  asyncHandler(async (req, res) => {
    const parsed = tokenSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ valid: false, reason: "invalid_payload" });
    }

    const result = await validateInviteToken(parsed.data.token);
    if (!result.valid) {
      return res.json({ valid: false, reason: "invalid" });
    }

    res.json({
      valid: true,
      inviteId: result.inviteId ?? null,
      campaign: result.campaign ?? null,
    });
  }),
);

router.post(
  "/consume",
  inviteAttemptLimiter,
  asyncHandler(async (req, res) => {
    const parsed = consumeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ok: false, error: "invalid_payload" });
    }

    if (!req.user?.id) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    if (req.user.id !== parsed.data.userId) {
      return res.status(403).json({ ok: false, error: "user_mismatch" });
    }

    const result = await consumeInviteToken(parsed.data.token, parsed.data.userId);
    if (!result.valid) {
      if (result.reason === "user_not_found") {
        return res.status(404).json({ ok: false, error: "user_not_found" });
      }
      return res.status(403).json({ ok: false, error: "invalid_invite" });
    }

    console.info("[invites] consumed", {
      userId: parsed.data.userId,
      inviteId: result.inviteId ?? null,
    });

    res.json({ ok: true, inviteId: result.inviteId ?? null });
  }),
);
