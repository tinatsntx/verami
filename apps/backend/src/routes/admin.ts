import express from "express";
import { Prisma, AdminVerifyStatus, AdminDisputeState } from "@prisma/client";

import { prisma } from "../db/prisma";
import { requireAdmin } from "../middleware/adminAuth";
import { downloadSelfie } from "../services/selfieStorage.js";

const router = express.Router();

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
}) {
  const { actor, action, entityType, entityId, before, after, notes } = params;
  await prisma.adminAudit.create({
    data: {
      actor,
      action,
      entityType,
      entityId,
      before: before ? (before as Prisma.InputJsonValue) : undefined,
      after: after ? (after as Prisma.InputJsonValue) : undefined,
      notes: notes ?? undefined,
    },
  });
}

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

router.post("/verifications/:id/approve", async (req, res) => {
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
  });

  res.json({ ok: true, item: updated });
});

router.post("/verifications/:id/deny", async (req, res) => {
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
  });

  res.json({ ok: true, item: updated });
});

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

router.post("/disputes/:id/update", async (req, res) => {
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
  });

  res.json({ ok: true, item: updated });
});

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

router.post("/ai-flags/:id/dismiss", async (req, res) => {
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
  });

  res.json({ ok: true, item: updated });
});

router.post("/ai-flags/:id/escalate", async (req, res) => {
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
  });

  res.json({ ok: true, item: updated });
});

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
    const selfie = await downloadSelfie(user.selfieUrl);
    res.setHeader("Content-Type", selfie.contentType || "image/jpeg");
    res.send(selfie.data);
  } catch (error: any) {
    console.error("[admin] selfie download error:", error?.message || error);
    res.status(500).json({ error: "download_failed" });
  }
});

router.post("/selfies/:userId/approve", async (req, res) => {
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
  });

  res.json({ ok: true });
});

router.post("/selfies/:userId/reject", async (req, res) => {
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
  });

  res.json({ ok: true });
});

export { router as adminRouter };
