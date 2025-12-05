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

const router = Router();

const holdSchema = z.object({
  userId: z.string().uuid(),
  dateId: z.string().uuid(),
});

const confirmSchema = z.object({
  orderId: z.string().min(1),
});

const stakeIdSchema = z.object({
  stakeIntentId: z.string().uuid(),
});

router.post("/hold", validate(holdSchema), requireBasicIdentity(), async (req, res) => {
  try {
    const { userId, dateId } = req.body as z.infer<typeof holdSchema>;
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
    const stake = await getStakeIntentByOrderId(orderId);
    if (!stake) {
      return res.status(404).json({ ok: false, error: "stake_not_found" });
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
    const stake = await getStakeIntentById(stakeIntentId);
    if (!stake || stake.provider !== "paypal") {
      return res.status(404).json({ ok: false, error: "stake_not_found" });
    }
    if (!stake.paypalAuthorizationId) {
      return res.status(400).json({ ok: false, error: "missing_authorization" });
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
    const stake = await getStakeIntentById(stakeIntentId);
    if (!stake || stake.provider !== "paypal") {
      return res.status(404).json({ ok: false, error: "stake_not_found" });
    }
    if (!stake.paypalAuthorizationId) {
      return res.status(400).json({ ok: false, error: "missing_authorization" });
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
    const { userId, dateId } = req.query as { userId?: string; dateId?: string };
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
    const stake = await getStakeIntentById(stakeIntentId);
    if (!stake || stake.provider !== "paypal") {
      return res.status(404).json({ ok: false, error: "stake_not_found" });
    }
    if (!stake.paypalAuthorizationId) {
      return res.status(400).json({ ok: false, error: "missing_authorization" });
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
