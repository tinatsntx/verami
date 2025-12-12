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

router.post("/initiate", validate(initiateStakeSchema), requireBasicIdentity(), async (req, res) => {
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
});

router.post("/:id/authorize-paypal", validate(authorizeSchema), requireBasicIdentity(), async (req, res) => {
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
});

router.get("/:id", requireBasicIdentity(), async (req, res) => {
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
});

router.post("/:id/cancel", requireBasicIdentity(), async (req, res) => {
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
});

router.post("/:id/confirm-show", requireBasicIdentity(), async (req, res) => {
  const { id } = req.params as { id: string };
  const userId = req.user?.id;
  if (!userId) {
    return res.status(401).json({ ok: false, error: "unauthorized" });
  }
  const stake = userId ? await assertParticipant(id, userId) : await getDateStake(id);
  if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
  const updated = await setDateStakeStatus(id, "released_one", { releasedAt: new Date() });
  res.json({ ok: true, stake: updated });
});

router.post("/:id/complete", requireBasicIdentity(), async (req, res) => {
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
});
router.post("/hold", validate(holdSchema), requireBasicIdentity(), async (req, res) => {
  try {
    const userId = req.user?.id;
    const { dateId } = req.body as z.infer<typeof holdSchema>;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ ok: false, error: "user_not_found" });
    }
    const amountValue = (DEFAULTS.stakeCents / 100).toFixed(2);
    const order = await createPaypalOrder({
      userId,
      dateId,
      amount: amountValue,
      currency: "USD",
    });
    const approveUrl = order.links?.find((link) => link.rel === "approve")?.href;
    if (!approveUrl) {
      return res.status(502).json({ ok: false, error: "approve_url_missing" });
    }

    const stake = await createPaypalStakeIntent({
      userId,
      dateId,
      orderId: order.id,
      amountCents: DEFAULTS.stakeCents,
      currency: "usd",
    });

    res.json({
      ok: true,
      approveUrl,
      orderId: order.id,
      stakeIntentId: stake.id,
    });

    console.info("[stakes] hold created", {
      userId,
      dateId,
      orderId: order.id,
      stakeIntentId: stake.id,
      status: stake.status,
    });
  } catch (error: any) {
    console.error("[stakes] hold error:", error?.message || error);
    res.status(500).json({ ok: false, error: "hold_failed" });
  }
});

router.post("/confirm", validate(confirmSchema), async (req, res) => {
  try {
    const { orderId } = req.body as z.infer<typeof confirmSchema>;
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const stake = await getStakeIntentByOrderId(orderId);
    if (!stake) {
      return res.status(404).json({ ok: false, error: "stake_not_found" });
    }
    if (stake.userId && stake.userId !== userId) {
      return res.status(403).json({ ok: false, error: "stake_forbidden" });
    }
    const authorization = await authorizePaypalOrder(orderId);
    const updated = await markStakeAuthorized(orderId, authorization.id);
    res.json({
      ok: true,
      stakeIntentId: updated.id,
      status: updated.status,
      authorizationId: authorization.id,
    });

    console.info("[stakes] authorized", {
      stakeIntentId: updated.id,
      orderId,
      authorizationId: authorization.id,
      status: updated.status,
    });
  } catch (error: any) {
    console.error("[stakes] confirm error:", error?.message || error);
    res.status(500).json({ ok: false, error: "confirm_failed" });
  }
});

router.post("/capture", validate(stakeIdSchema), async (req, res) => {
  try {
    const { stakeIntentId } = req.body as z.infer<typeof stakeIdSchema>;
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const stake = await getStakeIntentById(stakeIntentId);
    if (!stake || stake.provider !== "paypal") {
      return res.status(404).json({ ok: false, error: "stake_not_found" });
    }
    if (!stake.paypalAuthorizationId) {
      return res.status(400).json({ ok: false, error: "missing_authorization" });
    }
    if (stake.userId && stake.userId !== userId) {
      return res.status(403).json({ ok: false, error: "stake_forbidden" });
    }
    await capturePaypalAuthorization(stake.paypalAuthorizationId);
    const updated = await updateStakeStatusById(stakeIntentId, "captured");
    res.json({ ok: true, status: updated.status });

    console.info("[stakes] captured", {
      stakeIntentId,
      authorizationId: stake.paypalAuthorizationId,
      status: updated.status,
    });
  } catch (error: any) {
    console.error("[stakes] capture error:", error?.message || error);
    res.status(500).json({ ok: false, error: "capture_failed" });
  }
});

router.post("/void", validate(stakeIdSchema), async (req, res) => {
  try {
    const { stakeIntentId } = req.body as z.infer<typeof stakeIdSchema>;
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const stake = await getStakeIntentById(stakeIntentId);
    if (!stake || stake.provider !== "paypal") {
      return res.status(404).json({ ok: false, error: "stake_not_found" });
    }
    if (!stake.paypalAuthorizationId) {
      return res.status(400).json({ ok: false, error: "missing_authorization" });
    }
    if (stake.userId && stake.userId !== userId) {
      return res.status(403).json({ ok: false, error: "stake_forbidden" });
    }
    await voidPaypalAuthorization(stake.paypalAuthorizationId);
    const updated = await updateStakeStatusById(stakeIntentId, "voided");
    res.json({ ok: true, status: updated.status });

    console.info("[stakes] voided", {
      stakeIntentId,
      authorizationId: stake.paypalAuthorizationId,
      status: updated.status,
    });
  } catch (error: any) {
    console.error("[stakes] void error:", error?.message || error);
    res.status(500).json({ ok: false, error: "void_failed" });
  }
});

router.get("/active", async (req, res) => {
  try {
    const userId = req.user?.id;
    const { dateId } = req.query as { dateId?: string };
    const stakes = await listActiveStakes({
      userId,
      dateId,
    });
    res.json({ ok: true, stakes });
  } catch (error: any) {
    console.error("[stakes] list active error:", error?.message || error);
    res.status(500).json({ ok: false, error: "list_failed" });
  }
});

router.post("/void/:id", async (req, res) => {
  try {
    const stakeIntentId = req.params.id;
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const stake = await getStakeIntentById(stakeIntentId);
    if (!stake || stake.provider !== "paypal") {
      return res.status(404).json({ ok: false, error: "stake_not_found" });
    }
    if (!stake.paypalAuthorizationId) {
      return res.status(400).json({ ok: false, error: "missing_authorization" });
    }
    if (stake.userId && stake.userId !== userId) {
      return res.status(403).json({ ok: false, error: "stake_forbidden" });
    }
    await voidPaypalAuthorization(stake.paypalAuthorizationId);
    const updated = await updateStakeStatusById(stakeIntentId, "voided");
    res.json({ ok: true, status: updated.status });

    console.info("[stakes] admin voided", {
      stakeIntentId,
      authorizationId: stake.paypalAuthorizationId,
      status: updated.status,
    });
  } catch (error: any) {
    console.error("[stakes] admin void error:", error?.message || error);
    res.status(500).json({ ok: false, error: "void_failed" });
  }
});

export { router };
