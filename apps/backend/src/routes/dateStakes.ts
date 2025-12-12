import { Router } from "express";
import { z } from "zod";

import { requireBasicIdentity } from "../middleware/requireBasicIdentity";
import {
  assertMatchParticipants,
  assertParticipant,
  computeRuleOutcome,
  createDateStake,
  getDateStake,
  setDateStakeStatus
} from "../services/dateStakeService.js";
import { authorizeOrder, createHold, voidAuthorization } from "../paypal/stakeClient.js";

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

router.post("/initiate", requireBasicIdentity(), async (req, res) => {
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
});

router.post("/:id/opt-in", requireBasicIdentity(), async (req, res) => {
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
  const updated = await setDateStakeStatus(id, stake.status, update);
  res.json({ ok: true, stake: updated });
});

router.post("/:id/authorize-paypal", requireBasicIdentity(), async (req, res) => {
  try {
    const { id } = req.params as { id: string };
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const stake = await assertParticipant(id, userId);
    if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
    if (!stake.initiatorOptIn || !stake.counterpartOptIn) {
      return res.status(400).json({ ok: false, error: "both_participants_must_opt_in" });
    }
    const order = await createHold(stake.amountCents, stake.currency);
    const authorized = await authorizeOrder(order.id);
    const authorizationId =
      authorized.purchase_units?.[0]?.payments?.authorizations?.[0]?.id ?? authorized.id;
    const updated = await setDateStakeStatus(stake.id, "authorized", {
      paypalOrderId: order.id,
      paypalAuthorizationId: authorizationId,
      authorizedAt: new Date(),
      updatedAt: new Date()
    });
    res.json({
      ok: true,
      stake: updated,
      orderId: order.id,
      authorizationId
    });
  } catch (error: any) {
    console.error("[date-stakes] authorize error:", error?.message || error);
    res.status(500).json({ ok: false, error: "authorize_failed" });
  }
});

router.post("/:id/cancel", requireBasicIdentity(), async (req, res) => {
  const { id } = req.params as { id: string };
  const { grace } = cancelSchema.parse(req.body);
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  const stake = await assertParticipant(id, userId);
  if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
  if (stake.paypalAuthorizationId) {
    try {
      await voidAuthorization(stake.paypalAuthorizationId);
    } catch (error: any) {
      console.warn("[date-stakes] void on cancel failed", error?.message || error);
    }
  }
  const updated = await setDateStakeStatus(id, "failed", { ruleOutcome: grace ? "grace_cancel" : "cancelled" });
  res.json({ ok: true, stake: updated });
});

router.post("/:id/confirm-show", requireBasicIdentity(), async (req, res) => {
  const { id } = req.params as { id: string };
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  const stake = await assertParticipant(id, userId);
  if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
  const updated = await setDateStakeStatus(id, "released_one", { releasedAt: new Date() });
  res.json({ ok: true, stake: updated });
});

router.post("/:id/complete", requireBasicIdentity(), async (req, res) => {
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
  if (shouldVoid && stake.paypalAuthorizationId) {
    try {
      await voidAuthorization(stake.paypalAuthorizationId);
    } catch (error: any) {
      console.warn("[date-stakes] void on complete failed", error?.message || error);
    }
  }
  const updated = await setDateStakeStatus(id, "released_both", {
    completedAt: new Date(),
    releasedAt: new Date(),
    ruleOutcome,
    noShowUserId: noShowUserId ?? stake.noShowUserId ?? null
  });
  res.json({ ok: true, stake: updated });
});

export { router };
