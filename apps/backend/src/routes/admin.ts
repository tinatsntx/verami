import express from "express";
import rateLimit from "express-rate-limit";
import { Prisma, AdminVerifyStatus, AdminDisputeState } from "@prisma/client";
import { z } from "zod";

import { prisma } from "../db/prisma";
import { requireAdmin } from "../middleware/adminAuth";
import { downloadSelfie } from "../services/selfieStorage.js";
import { listActiveStakes, updateStakeStatusById } from "../services/stakeService.js";
import { voidPaypalAuthorization } from "../services/paypalClient.js";
import { asyncHandler } from "../middleware/errors";
import { validateResource } from "../middleware/validateResource";

const router = express.Router();
const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false
});

const idParamSchema = z.object({ id: z.string().uuid().or(z.string().min(1)) });
const disputeUpdateSchema = z.object({
  state: z.string().optional(),
  resolutionSummary: z.string().optional(),
  slaDue: z.string().optional(),
  notes: z.string().optional()
});
const notesSchema = z.object({ notes: z.string().optional() });
const reasonSchema = z.object({ reason: z.string().optional() });

const toInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

async function writeAudit(params: {
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  notes?: string | null;
  requestId?: string | undefined;
  payloadSummary?: Record<string, unknown> | undefined;
}) {
  const { actor, action, entityType, entityId, before, after, notes, requestId, payloadSummary } = params;
  const summary = payloadSummary ? JSON.stringify(payloadSummary) : null;
  const combinedNotes = [notes, summary, requestId ? `requestId=${requestId}` : null]
    .filter(Boolean)
    .join(" | ");
  await prisma.adminAudit.create({
    data: {
      actor,
      action,
      entityType,
      entityId,
      before: before ? (before as Prisma.InputJsonValue) : undefined,
      after: after ? (after as Prisma.InputJsonValue) : undefined,
      notes: combinedNotes || undefined,
    },
  });
}

router.use(adminLimiter as unknown as express.RequestHandler);
router.use(requireAdmin);
router.use(express.json());

// Verifications ----------------------------------------------------------------
router.get("/verifications", async (req, res) => {
  const limit = toInt(req.query.limit as string | undefined, 50);
  const status = (req.query.status as string | undefined)?.trim();

  const where: Prisma.AdminVerificationWhereInput = {};
  if (status) {
    where.status = status as AdminVerifyStatus;
  }

  const records = await prisma.adminVerification.findMany({
    where,
    orderBy: { submittedAt: "desc" },
    take: limit,
    include: { user: true },
  });

  res.json({ items: records });
});

router.post("/verifications/:id/approve", validateResource({ params: idParamSchema, body: notesSchema.optional() }), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const actor = (req as any).adminUser as string;
  const notes = (req.body?.notes as string | undefined)?.trim();

  const current = await prisma.adminVerification.findUnique({ where: { id } });
  if (!current) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.adminVerification.update({
    where: { id },
    data: { status: "approved", lastActionBy: actor, notes: notes ?? current.notes },
  });

  await writeAudit({
    actor,
    action: "verification.approve",
    entityType: "admin_verification",
    entityId: id,
    before: current,
    after: updated,
    notes,
    requestId: (req as any).requestId,
    payloadSummary: { id, notes }
  });

  res.json({ ok: true, item: updated });
}));

router.post("/verifications/:id/deny", validateResource({ params: idParamSchema, body: notesSchema.optional() }), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const actor = (req as any).adminUser as string;
  const notes = (req.body?.notes as string | undefined)?.trim();

  const current = await prisma.adminVerification.findUnique({ where: { id } });
  if (!current) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.adminVerification.update({
    where: { id },
    data: { status: "denied", lastActionBy: actor, notes: notes ?? current.notes },
  });

  await writeAudit({
    actor,
    action: "verification.deny",
    entityType: "admin_verification",
    entityId: id,
    before: current,
    after: updated,
    notes,
    requestId: (req as any).requestId,
    payloadSummary: { id, notes }
  });

  res.json({ ok: true, item: updated });
}));

// Disputes ---------------------------------------------------------------------
router.get("/disputes", async (req, res) => {
  const limit = toInt(req.query.limit as string | undefined, 50);
  const state = (req.query.state as string | undefined)?.trim();

  const where: Prisma.AdminDisputeWhereInput = {};
  if (state) {
    where.state = state as AdminDisputeState;
  }

  const items = await prisma.adminDispute.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  res.json({ items });
});

router.post("/disputes/:id/update", validateResource({ params: idParamSchema, body: disputeUpdateSchema }), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const actor = (req as any).adminUser as string;
  const { state, resolutionSummary, slaDue } = req.body ?? {};
  const notes = (req.body?.notes as string | undefined)?.trim();

  const current = await prisma.adminDispute.findUnique({ where: { id } });
  if (!current) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.adminDispute.update({
    where: { id },
    data: {
      state: state as AdminDisputeState ?? current.state,
      resolutionSummary: resolutionSummary ?? current.resolutionSummary,
      slaDue: slaDue ? new Date(slaDue) : current.slaDue,
    },
  });

  await writeAudit({
    actor,
    action: "dispute.update",
    entityType: "admin_dispute",
    entityId: id,
    before: current,
    after: updated,
    notes,
    requestId: (req as any).requestId,
    payloadSummary: { state, resolutionSummary, slaDue }
  });

  res.json({ ok: true, item: updated });
}));

// AI Flags ---------------------------------------------------------------------
router.get("/ai-flags", async (req, res) => {
  const limit = toInt(req.query.limit as string | undefined, 50);
  const status = (req.query.status as string | undefined)?.trim();

  const where: Prisma.AdminAiFlagWhereInput = {};
  if (status) {
    where.status = status;
  }

  const items = await prisma.adminAiFlag.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  res.json({ items });
});

router.post("/ai-flags/:id/dismiss", validateResource({ params: idParamSchema, body: notesSchema.optional() }), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const actor = (req as any).adminUser as string;
  const notes = (req.body?.notes as string | undefined)?.trim();

  const current = await prisma.adminAiFlag.findUnique({ where: { id } });
  if (!current) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.adminAiFlag.update({
    where: { id },
    data: { status: "dismissed", requiresHuman: false },
  });

  await writeAudit({
    actor,
    action: "ai_flag.dismiss",
    entityType: "admin_ai_flag",
    entityId: id,
    before: current,
    after: updated,
    notes,
    requestId: (req as any).requestId,
    payloadSummary: { id, status: "dismissed" }
  });

  res.json({ ok: true, item: updated });
}));

router.post("/ai-flags/:id/escalate", validateResource({ params: idParamSchema, body: notesSchema.optional() }), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const actor = (req as any).adminUser as string;
  const notes = (req.body?.notes as string | undefined)?.trim();

  const current = await prisma.adminAiFlag.findUnique({ where: { id } });
  if (!current) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.adminAiFlag.update({
    where: { id },
    data: { status: "escalated", requiresHuman: true },
  });

  await writeAudit({
    actor,
    action: "ai_flag.escalate",
    entityType: "admin_ai_flag",
    entityId: id,
    before: current,
    after: updated,
    notes,
    requestId: (req as any).requestId,
    payloadSummary: { id, status: "escalated" }
  });

  res.json({ ok: true, item: updated });
}));

// Selfies ---------------------------------------------------------------------
router.get("/selfies/pending", async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { selfieStatus: "pending" },
    select: {
      id: true,
      email: true,
      selfieUploadedAt: true,
      selfieUrl: true,
    },
    orderBy: { selfieUploadedAt: "desc" },
  });
  res.json({ items: users });
});

router.get("/selfies/:userId", async (req, res) => {
  const userId = req.params.userId;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { selfieUrl: true },
  });
  if (!user || !user.selfieUrl) {
    return res.status(404).json({ error: "not_found" });
  }
  try {
    const selfie = await downloadSelfie(user.selfieUrl, userId);
    if (selfie.url) {
      res.json({ url: selfie.url });
      return;
    }
    res.setHeader("Content-Type", selfie.contentType || "image/jpeg");
    res.send(selfie.data);
  } catch (error: any) {
    if (error?.message === "selfie_needs_reupload") {
      return res.status(400).json({ error: "selfie_needs_reupload" });
    }
    console.error("[admin] selfie download error:", error?.message || error);
    res.status(500).json({ error: "download_failed" });
  }
});

router.post("/selfies/:userId/approve", validateResource({ params: z.object({ userId: z.string().uuid() }), body: notesSchema.optional() }), asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  const actor = (req as any).adminUser as string;
  const notes = (req.body?.notes as string | undefined)?.trim();

  const before = await prisma.user.findUnique({ where: { id: userId } });
  if (!before) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      selfieStatus: "approved",
      selfieReviewReason: notes ?? "manual_approved",
      selfieLastCheckedAt: new Date(),
    },
  });

  await writeAudit({
    actor,
    action: "selfie.approve",
    entityType: "user",
    entityId: userId,
    before,
    after: updated,
    notes,
    requestId: (req as any).requestId,
    payloadSummary: { userId, status: "approved" }
  });

  res.json({ ok: true });
}));

router.post("/selfies/:userId/reject", validateResource({ params: z.object({ userId: z.string().uuid() }), body: reasonSchema.optional() }), asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  const actor = (req as any).adminUser as string;
  const reason = (req.body?.reason as string | undefined)?.trim() || "manual_rejected";

  const before = await prisma.user.findUnique({ where: { id: userId } });
  if (!before) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      selfieStatus: "rejected",
      selfieReviewReason: reason,
      selfieLastCheckedAt: new Date(),
    },
  });

  await writeAudit({
    actor,
    action: "selfie.reject",
    entityType: "user",
    entityId: userId,
    before,
    after: updated,
    notes: reason,
    requestId: (req as any).requestId,
    payloadSummary: { userId, status: "rejected" }
  });

  res.json({ ok: true });
}));

// Stakes ----------------------------------------------------------------------
router.get("/stakes/active", async (_req, res) => {
  const stakes = await listActiveStakes();
  const withUsers = await Promise.all(
    stakes.map(async (stake) => {
      const user = stake.userId
        ? await prisma.user.findUnique({ where: { id: stake.userId }, select: { email: true } })
        : null;
      return {
        ...stake,
        email: user?.email ?? null,
      };
    }),
  );
  res.json({ items: withUsers });
});

router.post("/stakes/:id/void", validateResource({ params: idParamSchema }), asyncHandler(async (req, res) => {
  const stakeId = req.params.id;
  const stake = await prisma.stakeIntent.findUnique({ where: { id: stakeId } });
  if (!stake || stake.provider !== "paypal") {
    return res.status(404).json({ error: "not_found" });
  }
  if (!stake.paypalAuthorizationId) {
    return res.status(400).json({ error: "missing_authorization" });
  }
  try {
    await voidPaypalAuthorization(stake.paypalAuthorizationId);
  } catch (error: any) {
    console.error("[admin] void paypal auth failed", error?.message || error);
    return res.status(502).json({ error: "void_failed" });
  }
  const updated = await updateStakeStatusById(stakeId, "voided");
  await writeAudit({
    actor: (req as any).adminUser as string,
    action: "stake.void",
    entityType: "stake_intent",
    entityId: stakeId,
    before: stake,
    after: updated,
    notes: "admin_void",
    requestId: (req as any).requestId,
    payloadSummary: { stakeId, authorizationId: stake.paypalAuthorizationId }
  });
  console.info("[admin] stake voided", { stakeId, authorizationId: stake.paypalAuthorizationId });
  res.json({ ok: true, item: updated });
}));

// Memberships -----------------------------------------------------------------
router.get("/memberships/past-due", async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { planStatus: { in: ["past_due", "canceled"] } },
    select: {
      id: true,
      email: true,
      planStatus: true,
      paypalSubscriptionId: true,
    },
    orderBy: { createdAt: "desc" },
  });
  res.json({ items: users });
});

// Identity status -------------------------------------------------------------
router.get("/identity", async (req, res) => {
  const state = String(req.query.state || "").trim().toLowerCase();
  const where: any = {};
  if (state === "unverified") {
    where.OR = [{ phoneVerified: false }, { selfieStatus: { notIn: ["approved"] } }];
  } else if (state === "pending") {
    where.OR = [{ selfieStatus: "pending" }, { phoneVerified: false }];
  } else if (state === "rejected") {
    where.selfieStatus = "rejected";
  }
  const users = await prisma.user.findMany({
    where,
    select: {
      id: true,
      email: true,
      phoneVerified: true,
      selfieStatus: true,
      selfieReviewReason: true,
      selfieUploadedAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json({ items: users });
});

export { router as adminRouter };
