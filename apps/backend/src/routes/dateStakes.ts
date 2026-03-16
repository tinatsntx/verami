import { Router } from "express";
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
import { refreshProjectedMatchMetrics } from "../services/matchOperatingMetrics";
import { recordMatchRankingOutcomeForUsers } from "../services/matchOutcomeTracking";
import { authorizeOrder, createHold, getApprovalLink, getOrder, voidAuthorization } from "../paypal/stakeClient.js";
import { AppError } from "../middleware/errors.js";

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

const authorizeSchema = z
  .object({
    userId: z.string().uuid().optional(),
    orderId: z.string().trim().min(1).optional(),
    payerId: z.string().trim().min(1).optional(),
  })
  .strict();

function parseOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function pickStakesReturnBase(req: any): string {
  const origin = req.get("origin")?.trim();
  const allowedEnv = parseOrigins(process.env.ALLOWED_ORIGINS ?? process.env.FRONTEND_ORIGIN);
  const extraAllowed = [
    "https://duet-concierge-web.onrender.com",
    "https://verami-intake-web-node.onrender.com",
    "https://verami.app",
    "https://www.verami.app",
    "https://intake.verami.app",
  ];

  const allowlist = new Set<string>([...allowedEnv, ...extraAllowed]);
  if (process.env.NODE_ENV !== "production") {
    ["http://127.0.0.1:5173", "http://localhost:5173", "http://127.0.0.1:4173", "http://localhost:4173"].forEach(
      (candidate) => allowlist.add(candidate),
    );
  }

  if (origin && allowlist.has(origin)) {
    return origin.replace(/\/+$/, "");
  }

  return (
    process.env.SELFIE_CAPTURE_BASE_URL ??
    process.env.FRONTEND_ORIGIN ??
    process.env.APP_URL ??
    "https://intake.verami.app"
  ).replace(/\/+$/, "");
}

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
    const authorizePayload = authorizeSchema.parse(req.body ?? {});
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ ok: false, error: "unauthorized" });
    }
    const stake = await assertParticipant(id, userId);
    if (!stake) return res.status(404).json({ ok: false, error: "stake_not_found" });
    if (!stake.initiatorOptIn || !stake.counterpartOptIn) {
      return res.status(400).json({ ok: false, error: "both_participants_must_opt_in" });
    }

    let orderId = stake.paypalOrderId ?? authorizePayload.orderId ?? null;
    if (!orderId) {
      const baseUrl = pickStakesReturnBase(req);
      const returnUrl = `${baseUrl}/stakes?stakeId=${encodeURIComponent(stake.id)}&approved=1`;
      const cancelUrl = `${baseUrl}/stakes?stakeId=${encodeURIComponent(stake.id)}&cancelled=1`;
      const order = await createHold(stake.amountCents, stake.currency, {
        returnUrl,
        cancelUrl,
        customId: stake.id,
      });
      orderId = order.id;
      const approvalUrl = getApprovalLink(order);
      const pendingStake = await setDateStakeStatus(stake.id, stake.status, {
        paypalOrderId: orderId,
        updatedAt: new Date(),
      });
      if (approvalUrl) {
        return res.json({
          ok: true,
          stake: pendingStake,
          orderId,
          approvalUrl,
          requiresApproval: true,
        });
      }
    }

    if (!orderId) {
      throw new AppError(500, "order_missing", "Unable to create PayPal order.");
    }

    let authorized;
    try {
      authorized = await authorizeOrder(orderId);
    } catch (error: any) {
      const message = String(error?.message ?? "").toLowerCase();
      if (
        message.includes("payer_action_required") ||
        message.includes("order not approved") ||
        message.includes("payer has not approved")
      ) {
        let approvalUrl: string | null = null;
        try {
          const order = await getOrder(orderId);
          approvalUrl = getApprovalLink(order);
        } catch {
          approvalUrl = null;
        }
        return res.status(409).json({
          ok: false,
          error: "payer_approval_required",
          orderId,
          approvalUrl,
        });
      }
      throw error;
    }

    const authorizationId = authorized.purchase_units?.[0]?.payments?.authorizations?.[0]?.id ?? authorized.id;
    const updated = await setDateStakeStatus(stake.id, "authorized", {
      paypalOrderId: orderId,
      paypalAuthorizationId: authorizationId,
      authorizedAt: new Date(),
      updatedAt: new Date()
    });
    await recordMatchRankingOutcomeForUsers({
      userIds: [updated.initiatorId, updated.counterpartId],
      type: "date_stake_authorized",
      meta: { stakeId: updated.id, matchId: updated.matchId, status: updated.status },
      requestId: (req as any).requestId ?? null,
    });
    await refreshProjectedMatchMetrics({
      userIds: [updated.initiatorId, updated.counterpartId],
      refreshSystem: true,
    });
    res.json({
      ok: true,
      stake: updated,
      orderId,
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
  await refreshProjectedMatchMetrics({
    userIds: [updated.initiatorId, updated.counterpartId],
    refreshSystem: true,
  });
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
  await refreshProjectedMatchMetrics({
    userIds: [updated.initiatorId, updated.counterpartId],
    refreshSystem: true,
  });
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
  if (ruleOutcome === "both_show") {
    await recordMatchRankingOutcomeForUsers({
      userIds: [updated.initiatorId, updated.counterpartId],
      type: "successful_date",
      meta: { stakeId: updated.id, matchId: updated.matchId, status: updated.status },
      requestId: (req as any).requestId ?? null,
    });
  }
  await refreshProjectedMatchMetrics({
    userIds: [updated.initiatorId, updated.counterpartId],
    refreshSystem: true,
  });
  res.json({ ok: true, stake: updated });
});

export { router };
