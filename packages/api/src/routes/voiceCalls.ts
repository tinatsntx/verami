import { Router } from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth";
import { requireFlag } from "../middleware/requireFlag";
import { createCallSession, endCallSession, recordFeedback, recordSignal, issueCallToken } from "../services/callService";
import { CallSignalType } from "@prisma/client";
import { rateLimit } from "../middleware/rateLimit";
import { env } from "../config/env";

const router = Router();
const callsLimiter = rateLimit({
  name: "calls",
  limit: env.RATE_LIMIT_CALLS_PER_MINUTE,
  windowMs: 60_000
});

const createSchema = z.object({
  matchId: z.string(),
  offer: z
    .object({
      sdp: z.string(),
      type: z.string().optional(),
      candidateType: z.string().optional()
    })
    .optional()
});

const signalSchema = z.object({
  type: z.nativeEnum(CallSignalType),
  payload: z.any()
});

const endSchema = z.object({
  reason: z.string().optional()
});

const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  notes: z.string().max(500).optional()
});

router.use(authMiddleware, requireFlag("webrtc_calls_v1"), callsLimiter);

router.post("/voice/calls", async (req, res, next) => {
  try {
    const body = createSchema.parse(req.body);
    const result = await createCallSession({
      userId: req.user!.sub,
      matchId: body.matchId
    });
    if (body.offer) {
      await recordSignal({
        callId: result.callId,
        senderId: req.user!.sub,
        type: CallSignalType.offer,
        payload: body.offer
      });
    }
    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
});

router.post("/voice/calls/:id/token", async (req, res, next) => {
  try {
    const data = await issueCallToken(req.params.id, req.user!.sub);
    res.json({ data });
  } catch (error) {
    next(error);
  }
});

router.post("/voice/calls/:id/signals", async (req, res, next) => {
  try {
    const body = signalSchema.parse(req.body);
    await recordSignal({
      callId: req.params.id,
      senderId: req.user!.sub,
      type: body.type,
      payload: body.payload
    });
    res.status(202).json({ ok: true });
  } catch (error) {
    next(error);
  }
});

router.post("/voice/calls/:id/end", async (req, res, next) => {
  try {
    const body = endSchema.parse(req.body ?? {});
    const result = await endCallSession({
      callId: req.params.id,
      userId: req.user!.sub,
      reason: body.reason
    });
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
});

router.post("/voice/calls/:id/feedback", async (req, res, next) => {
  try {
    const body = feedbackSchema.parse(req.body);
    await recordFeedback({
      callId: req.params.id,
      userId: req.user!.sub,
      rating: body.rating,
      notes: body.notes
    });
    res.status(201).json({ ok: true });
  } catch (error) {
    next(error);
  }
});

export default router;
