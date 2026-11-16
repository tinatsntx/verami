import { Router } from "express";
import { AppError, asyncHandler } from "../middleware/errors";
import { z } from "zod";

import { requireBasicIdentity } from "../middleware/requireBasicIdentity";
import { prisma } from "../db/prisma";
import {
  assertMatchParticipants,
  assertParticipant,
  computeRuleOutcome,
  createDateStake,
  setDateStakeStatus
} from "../services/dateStakeService.js";
import { recordMatchRankingOutcomeForUsers } from "../services/matchOutcomeTracking";
import { authorizeDateStakeHandler } from "./dateStakeAuthorization";
import { reconcileIneligibleStake } from "../services/dateStakeAuthorization";

const router = Router();

const initiateSchema = z.object({
  matchId: z.string().uuid(),
  initiatorId: z.string().uuid(),
  counterpartId: z.string().uuid(),
  amountCents: z.number().int().positive(),
  currency: z.string().optional(),
  graceWindowHours: z.number().int().positive().max(168),
  initiatorOptIn: z.boolean().optional(),
  counterpartOptIn: z.boolean().optional()
});

const optInSchema = z.object({
  optIn: z.boolean()
});

const completeSchema = z.object({
  bothShow: z.boolean().optional(),
  grace: z.boolean().optional(),
  noShowUserId: z.string().uuid().optional()
});

const cancelSchema = z.object({
  grace: z.boolean().optional()
});

router.post("/initiate", requireBasicIdentity(), asyncHandler(async (req, res) => {
  try {
    const payload = initiateSchema.parse(req.body);
    const requesterId = req.user?.id;
    if (!requesterId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    if (payload.initiatorId !== requesterId) {
      return res.status(403).json({ ok: false, error: "initiator_mismatch" });
    }
    const matchOk = await assertMatchParticipants({
      matchId: payload.matchId,
      initiatorId: payload.initiatorId,
      counterpartId: payload.counterpartId
    });
    if (!matchOk) {
      return res.status(403).json({ ok: false, error: "match_participant_mismatch" });
    }

    const match = await prisma.match.findUnique({
      where: { id: payload.matchId },
      select: {
        status: true,
        closesAt: true,
        messages: {
          take: 1,
          select: { id: true },
        },
      },
    });
    if (!match) {
      return res.status(404).json({ ok: false, error: "match_not_found" });
    }
    if (match.status !== "chat_open") {
      return res.status(409).json({
        ok: false,
        error: "date_stake_requires_active_chat",
        code: "DATE_STAKE_REQUIRES_ACTIVE_CHAT",
        message: "Date Stakes unlock after both people open chat.",
      });
    }
    if (!match.messages.length) {
      return res.status(409).json({
        ok: false,
        error: "date_stake_requires_first_message",
        code: "DATE_STAKE_REQUIRES_FIRST_MESSAGE",
        message: "Send a first message before starting Date Stakes.",
      });
    }
    if (match.closesAt && match.closesAt <= new Date()) {
      return res.status(409).json({
        ok: false,
        error: "date_stake_match_expired",
        code: "DATE_STAKE_MATCH_EXPIRED",
        message: "This match window expired before Date Stakes could start.",
      });
    }
    const stake = await createDateStake({
      matchId: payload.matchId,
      initiatorId: payload.initiatorId,
      counterpartId: payload.counterpartId,
      amountCents: payload.amountCents,
      currency: payload.currency,
      graceWindowHours: payload.graceWindowHours,
      initiatorOptIn: payload.initiatorOptIn,
      counterpartOptIn: payload.counterpartOptIn
    });
    res.json({ ok: true, stake });
  } catch (error: any) {
    console.error("[date-stakes] initiate error:", error?.message || error);
    res.status(500).json({ ok: false, error: "initiate_failed" });
  }
}));

router.post("/:id/opt-in", requireBasicIdentity(), asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const { optIn } = optInSchema.parse(req.body);
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  const stake = await assertParticipant(id, userId);
  if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
  const update: any = {};
  if (userId === stake.initiatorId) update.initiatorOptIn = optIn;
  if (userId === stake.counterpartId) update.counterpartOptIn = optIn;
  const updated = await prisma.dateStake.update({ where: { id }, data: update });
  res.json({ ok: true, stake: updated });
}));

router.post("/:id/authorize-paypal", requireBasicIdentity(), asyncHandler(authorizeDateStakeHandler));

router.post("/:id/cancel", requireBasicIdentity(), asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const { grace } = cancelSchema.parse(req.body);
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  const stake = await assertParticipant(id, userId);
  if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
  const updated = await setDateStakeStatus(id, "failed", { ruleOutcome: grace ? "grace_cancel" : "cancelled" });
  if (updated.paypalOrderId) await reconcileIneligibleStake(updated);
  res.json({ ok: true, stake: updated });
}));

router.post("/:id/confirm-show", requireBasicIdentity(), asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  const stake = await assertParticipant(id, userId);
  if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
  const updated = await setDateStakeStatus(id, "released_one", { releasedAt: new Date() });
  res.json({ ok: true, stake: updated });
}));

router.post("/:id/complete", requireBasicIdentity(), asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const { bothShow, grace, noShowUserId } = completeSchema.parse(req.body);
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  const stake = await assertParticipant(id, userId);
  if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
  const ruleOutcome = computeRuleOutcome({
    bothShow: bothShow ?? true,
    graceTriggered: grace ?? false,
    noShowUserId
  });
  const shouldVoid = ruleOutcome === "both_show" || ruleOutcome === "grace_cancel";
  if (stake.status === "released_both") {
    if (!shouldVoid || stake.ruleOutcome !== ruleOutcome) {
      throw new AppError(409, "stake_already_completed", "This Date Stake outcome is final.");
    }
    // Same-outcome retry only releases remaining holds; never rewrite final state.
    await reconcileIneligibleStake(stake);
    return res.json({ ok: true, stake });
  }
  const updated = await setDateStakeStatus(id, "released_both", {
    completedAt: new Date(),
    releasedAt: new Date(),
    ruleOutcome,
    noShowUserId: noShowUserId ?? stake.noShowUserId ?? null
  });
  try {
    if (ruleOutcome === "both_show") {
      await recordMatchRankingOutcomeForUsers({
        userIds: [updated.initiatorId, updated.counterpartId],
        type: "successful_date",
        meta: { stakeId: updated.id, matchId: updated.matchId, status: updated.status },
        requestId: (req as any).requestId ?? null,
      });
    }
  } finally {
    // Completion tracking and required hold release must not suppress each other.
    if (shouldVoid && updated.paypalOrderId) await reconcileIneligibleStake(updated);
  }
  res.json({ ok: true, stake: updated });
}));

export { router };
