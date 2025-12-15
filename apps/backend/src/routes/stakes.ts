import { Router } from "express";
import { z } from "zod";

import { prisma } from "../db/prisma";
import { DEFAULTS } from "../config/defaults.js";
import { validate } from "../middleware/validate";
import { requireBasicIdentity } from "../middleware/requireBasicIdentity";
import {
  authorizePaypalOrder,
  capturePaypalAuthorization,
  createPaypalOrder,
  voidPaypalAuthorization,
} from "../services/paypalClient.js";
import {
  createPaypalStakeIntent,
  getStakeIntentById,
  getStakeIntentByOrderId,
  listActiveStakes,
  markStakeAuthorized,
  updateStakeStatusById,
} from "../services/stakeService.js";
import {
  assertMatchParticipants,
  assertParticipant,
  createDateStake,
  getDateStake,
  setDateStakeStatus,
} from "../services/dateStakeService.js";
import { authorizeOrder, createHold, voidAuthorization } from "../paypal/stakeClient.js";
import { asyncHandler } from "../middleware/errors";

const router = Router();

const holdSchema = z.object({
  dateId: z.string().uuid(),
});

const confirmSchema = z.object({
  orderId: z.string().min(1),
});

const stakeIdSchema = z.object({
  stakeIntentId: z.string().uuid(),
});

const initiateStakeSchema = z.object({
  matchId: z.string().uuid(),
  initiatorId: z.string().uuid(),
  counterpartId: z.string().uuid(),
  amountCents: z.number().int().positive(),
  currency: z.string().optional(),
  graceWindowHours: z.number().int().positive().max(168)
});

const authorizeSchema = z.object({
  orderId: z.string().min(1),
});

router.post("/initiate", validate(initiateStakeSchema), requireBasicIdentity(), asyncHandler(async (req, res) => {
  try {
  const payload = req.body as z.infer<typeof initiateStakeSchema>;
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  if (payload.initiatorId !== userId) {
    return res.status(403).json({ ok: false, error: "initiator_mismatch" });
  }
  const matchOk = await assertMatchParticipants({
    matchId: payload.matchId,
    initiatorId: payload.initiatorId,
    counterpartId: payload.counterpartId,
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
    initiatorOptIn: true,
    counterpartOptIn: true,
  });
  res.json({ ok: true, stake });
  } catch (error: any) {
    console.error("[date-stakes] initiate error:", error?.message || error);
    res.status(500).json({ ok: false, error: "initiate_failed" });
  }
}));

router.post("/:id/authorize-paypal", validate(authorizeSchema), requireBasicIdentity(), asyncHandler(async (req, res) => {
  try {
    const { id } = req.params as { id: string };
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const stake = userId ? await assertParticipant(id, userId) : await getDateStake(id);
    if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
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
    console.info("[date-stakes] authorized", { stakeId: stake.id, orderId: order.id, authorizationId });
  } catch (error: any) {
    console.error("[date-stakes] authorize error:", error?.message || error);
    res.status(500).json({ ok: false, error: "authorize_failed" });
  }
}));

router.get("/:id", requireBasicIdentity(), asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  const stake = userId ? await assertParticipant(id, userId) : await getDateStake(id);
  if (!stake) {
    return res.status(404).json({ ok: false, error: "stake_not_found" });
  }
  res.json({ ok: true, stake });
}));

router.post("/:id/cancel", requireBasicIdentity(), asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  const stake = userId ? await assertParticipant(id, userId) : await getDateStake(id);
  if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
  if (stake.paypalAuthorizationId) {
    try {
      await voidAuthorization(stake.paypalAuthorizationId);
    } catch (error: any) {
      console.warn("[date-stakes] void on cancel failed", error?.message || error);
    }
  }
  const updated = await setDateStakeStatus(id, "failed", { ruleOutcome: "cancelled" });
  res.json({ ok: true, stake: updated });
}));

router.post("/:id/confirm-show", requireBasicIdentity(), asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  const stake = userId ? await assertParticipant(id, userId) : await getDateStake(id);
  if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
  const updated = await setDateStakeStatus(id, "released_one", { releasedAt: new Date() });
  res.json({ ok: true, stake: updated });
}));

router.post("/:id/complete", requireBasicIdentity(), asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  const stake = userId ? await assertParticipant(id, userId) : await getDateStake(id);
  if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
  if (stake.paypalAuthorizationId) {
    try {
      await voidAuthorization(stake.paypalAuthorizationId);
    } catch (error: any) {
      console.warn("[date-stakes] void on complete failed", error?.message || error);
    }
  }
  const updated = await setDateStakeStatus(id, "released_both", {
    completedAt: new Date(),
    releasedAt: new Date(),
    ruleOutcome: "both_show"
  });
  res.json({ ok: true, stake: updated });
}));

export { router };
