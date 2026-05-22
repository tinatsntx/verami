import { Router, type Request, type RequestHandler } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { z } from "zod";

import { AppError, asyncHandler } from "../middleware/errors";
import { validateBody } from "../middleware/validate";
import { createFaceCheckAttempt, faceCheckEnabled } from "../services/faceCheck";
import {
  createAgentSuggestions,
  evaluateAgentRisk,
  getAgentClientFlags,
  recordAgentFeedback,
  recordMessagingInterstitial,
  submitSentinelFaceCheck,
} from "../services/agentPersonas";
import { getFaceCheckThresholdsVersion } from "../config/flags";

export const agentRouter = Router();

type AgentRateLimitRequest = {
  user?: { id?: string };
  ip?: string;
};

const rateLimitKey = (req: AgentRateLimitRequest) =>
  req.user?.id ? `user:${req.user.id}` : ipKeyGenerator(req.ip ?? "unknown");

const agentLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => rateLimitKey(req as AgentRateLimitRequest),
}) as unknown as RequestHandler;

const faceCheckInitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => rateLimitKey(req as AgentRateLimitRequest),
}) as unknown as RequestHandler;

const suggestionTypeSchema = z.enum(["why_match", "opener", "nudge", "date_plan"]);
const conciergeSurfaceSchema = z.enum(["discovery", "inbox", "post_match"]);

const suggestionsSchema = z
  .object({
    surface: conciergeSurfaceSchema.optional().default("discovery"),
    matchId: z.string().uuid().optional(),
    partnerName: z.string().trim().min(1).max(120).optional(),
    lastMessage: z.string().trim().max(1000).optional(),
    profile: z
      .object({
        interests: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
        values: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
        chemistryTags: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
      })
      .partial()
      .optional(),
    types: z.array(suggestionTypeSchema).min(1).max(4).optional(),
  })
  .strict();

const feedbackSchema = z
  .object({
    trackingId: z.string().trim().min(8).max(128),
    suggestionId: z.string().uuid().optional(),
    outcome: z.enum(["accepted", "edited", "rejected", "ignored", "sent"]),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const faceCheckSubmitSchema = z
  .object({
    attemptId: z.string().uuid(),
  })
  .strict();

const riskEvaluateSchema = z
  .object({
    action: z.enum(["message", "photo", "account_change", "link", "profile"]),
    text: z.string().trim().max(5000).optional(),
    urls: z.array(z.string().trim().min(1).max(2048)).max(10).optional(),
    context: z.record(z.unknown()).optional(),
    interstitialAction: z.enum(["shown", "bypassed"]).optional(),
    riskDecisionId: z.string().uuid().optional(),
  })
  .strict();

function requireUserId(req: Request): string {
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  return userId;
}

function requestId(req: Request): string | null {
  const raw = (req as any).requestId ?? req.headers["x-request-id"];
  return typeof raw === "string" && raw.trim().length ? raw.trim() : null;
}

function faceCheckStepInstruction(step: string): string {
  switch (step) {
    case "front":
      return "Look straight into the camera.";
    case "left":
      return "Turn your head slightly left.";
    case "right":
      return "Turn your head slightly right.";
    case "look_up":
      return "Tilt your chin up slightly.";
    case "look_down":
      return "Tilt your chin down slightly.";
    case "smile":
      return "Give a natural smile.";
    default:
      return "Center your face in frame.";
  }
}

agentRouter.use(agentLimiter);

agentRouter.get(
  "/flags",
  asyncHandler(async (_req, res) => {
    res.json({
      ok: true,
      flags: getAgentClientFlags(),
    });
  }),
);

agentRouter.post(
  "/concierge/suggestions",
  validateBody(suggestionsSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const body = req.body as z.infer<typeof suggestionsSchema>;
    const result = await createAgentSuggestions({
      memberId: userId,
      context: {
        surface: body.surface,
        matchId: body.matchId,
        partnerName: body.partnerName,
        lastMessage: body.lastMessage,
        profile: body.profile,
      },
      types: body.types,
      requestId: requestId(req),
    });

    res.json({
      ok: true,
      enabled: result.enabled,
      mode: result.mode,
      requiresConfirm: true,
      suggestions: result.suggestions.map((suggestion) => ({
        id: suggestion.id,
        type: suggestion.type,
        text: suggestion.text,
        rationales: suggestion.rationales,
        trackingId: suggestion.trackingId,
        requiresConfirm: suggestion.requiresConfirm,
        createdAt: suggestion.createdAt.toISOString(),
      })),
    });
  }),
);

agentRouter.post(
  "/concierge/feedback",
  validateBody(feedbackSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const body = req.body as z.infer<typeof feedbackSchema>;
    const feedback = await recordAgentFeedback({
      memberId: userId,
      trackingId: body.trackingId,
      suggestionId: body.suggestionId ?? null,
      outcome: body.outcome,
      reason: body.reason ?? null,
      requestId: requestId(req),
    });
    res.status(201).json({
      ok: true,
      feedback: {
        id: feedback.id,
        suggestionId: feedback.suggestionId,
        trackingId: feedback.trackingId,
        outcome: feedback.outcome,
        createdAt: feedback.createdAt.toISOString(),
      },
    });
  }),
);

agentRouter.post(
  "/sentinel/facecheck/init",
  faceCheckInitLimiter,
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    if (!faceCheckEnabled()) {
      throw new AppError(503, "FACECHECK_UNAVAILABLE", "Face Check is not enabled.", {
        reason: "facecheck_disabled",
        retryable: false,
      });
    }

    let attempt;
    try {
      attempt = await createFaceCheckAttempt(userId);
    } catch (error: any) {
      if (error?.message === "facecheck_attempt_limit") {
        throw new AppError(429, "RATE_LIMITED", "You’ve reached the Face Check retry limit for today.", {
          reason: "facecheck_attempt_limit",
        });
      }
      throw error;
    }

    const uploadPathBase = "/api/identity/facecheck/attempt";
    const uploadUrls = Object.fromEntries(
      attempt.challengeSteps.map((step) => [
        step,
        `${uploadPathBase}/${attempt.attemptId}/upload?step=${encodeURIComponent(step)}`,
      ]),
    ) as Record<string, string>;
    const steps = attempt.challengeSteps.map((step) => ({
      step,
      nonce: attempt.stepNonces[step],
      uploadUrl: uploadUrls[step],
      instruction: faceCheckStepInstruction(step),
    }));

    res.status(201).json({
      ok: true,
      attemptId: attempt.attemptId,
      requiredSteps: attempt.challengeSteps,
      optionalSteps: [],
      challengeSteps: attempt.challengeSteps,
      steps,
      expiresAt: attempt.expiresAt,
      uploadUrls,
      thresholdsVersion: getFaceCheckThresholdsVersion(),
    });
  }),
);

agentRouter.post(
  "/sentinel/facecheck/submit",
  validateBody(faceCheckSubmitSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const body = req.body as z.infer<typeof faceCheckSubmitSchema>;
    try {
      const result = await submitSentinelFaceCheck({ memberId: userId, attemptId: body.attemptId });
      res.json({
        ok: true,
        attemptId: body.attemptId,
        status: result.status,
        reasons: result.reasons,
        reviewToken: result.reviewToken,
      });
    } catch (error: any) {
      const reason = error?.message ?? "facecheck_submit_failed";
      if (reason === "facecheck_attempt_not_found") {
        throw new AppError(404, "NOT_FOUND", "Face Check attempt not found.", { reason });
      }
      if (reason === "facecheck_attempt_expired") {
        throw new AppError(410, "GONE", "This Face Check session expired. Start a new check.", { reason });
      }
      throw error;
    }
  }),
);

agentRouter.post(
  "/sentinel/risk/evaluate",
  validateBody(riskEvaluateSchema),
  asyncHandler(async (req, res) => {
    const userId = requireUserId(req);
    const body = req.body as z.infer<typeof riskEvaluateSchema>;
    if (body.interstitialAction && body.riskDecisionId) {
      await recordMessagingInterstitial({
        memberId: userId,
        riskDecisionId: body.riskDecisionId,
        action: body.interstitialAction,
        requestId: requestId(req),
      });
      return res.json({ ok: true, recorded: true });
    }

    const decision = await evaluateAgentRisk({
      memberId: userId,
      action: body.action,
      text: body.text ?? null,
      urls: body.urls,
      context: body.context,
      requestId: requestId(req),
    });
    if (decision.decision === "challenge" || decision.decision === "block") {
      await recordMessagingInterstitial({
        memberId: userId,
        riskDecisionId: decision.id,
        action: "shown",
        requestId: requestId(req),
      });
    }

    res.json({
      ok: true,
      mode: decision.mode,
      action: decision.action,
      decision: decision.decision,
      enforced: decision.enforced,
      reasons: decision.reasons,
      remediations: decision.remediations,
      cooldownSeconds: decision.cooldownSeconds,
      riskDecisionId: decision.id,
      createdAt: decision.createdAt,
    });
  }),
);
