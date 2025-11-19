import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { adminAuthMiddleware } from "../middleware/adminAuth";
import {
  AccountDeletionError,
  cancelAccountDeletion,
  getAccountDeletionState,
  requestAccountDeletion
} from "../services/accountDeletionService";
import { getLatestDataExport } from "../services/dataExportService";

const router = Router();
router.use(adminAuthMiddleware);

const searchSchema = z.object({
  query: z.string().min(2)
});

const forceSchema = z.object({
  reason: z.string().max(500).optional()
});

const holdSchema = z.object({
  reason: z.string().min(3).max(500)
});

const billingSchema = z.object({
  status: z.string().min(2).max(50)
});

router.get("/admin/accounts/search", async (req, res) => {
  const params = searchSchema.safeParse(req.query);
  if (!params.success) {
    res.status(400).json({ error: "BAD_QUERY" });
    return;
  }
  const { query } = params.data;
  const where = query.includes("@") ? { email: query.toLowerCase() } : { id: query };
  const user = await prisma.user.findUnique({
    where,
    select: {
      id: true,
      email: true,
      displayName: true,
      phoneNumber: true,
      accountStatus: true,
      deletionHold: true,
      deletionHoldReason: true,
      billingStatus: true,
      deletionRequestedAt: true,
      deletionExecutableAt: true,
      deletedAt: true
    }
  });
  if (!user) {
    res.status(404).json({ error: "NOT_FOUND" });
    return;
  }
  const [deletionState, audit, exportStatus] = await Promise.all([
    getAccountDeletionState(user.id),
    prisma.deletionAuditLog.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 50
    }),
    getLatestDataExport(user.id)
  ]);
  res.json({
    data: {
      user,
      deletionState,
      audit,
      exportStatus
    }
  });
});

router.post("/admin/accounts/:id/force-delete", async (req, res, next) => {
  try {
    const payload = forceSchema.parse(req.body ?? {});
    const state = await requestAccountDeletion(req.params.id, "admin", payload.reason, { force: true });
    res.status(202).json({ data: state });
  } catch (error) {
    if (error instanceof AccountDeletionError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    next(error);
  }
});

router.post("/admin/accounts/:id/cancel", async (req, res, next) => {
  try {
    const state = await cancelAccountDeletion(req.params.id, "admin");
    res.json({ data: state });
  } catch (error) {
    if (error instanceof AccountDeletionError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    next(error);
  }
});

router.post("/admin/accounts/:id/legal-hold", async (req, res) => {
  const payload = holdSchema.parse(req.body ?? {});
  await prisma.user.update({
    where: { id: req.params.id },
    data: {
      deletionHold: true,
      deletionHoldReason: payload.reason
    }
  });
  res.json({ ok: true });
});

router.delete("/admin/accounts/:id/legal-hold", async (req, res) => {
  await prisma.user.update({
    where: { id: req.params.id },
    data: {
      deletionHold: false,
      deletionHoldReason: null
    }
  });
  res.json({ ok: true });
});

router.post("/admin/accounts/:id/billing", async (req, res) => {
  const payload = billingSchema.parse(req.body ?? {});
  await prisma.user.update({
    where: { id: req.params.id },
    data: { billingStatus: payload.status }
  });
  res.json({ ok: true });
});

router.get("/admin/accounts/:id/audit", async (req, res) => {
  const audit = await prisma.deletionAuditLog.findMany({
    where: { userId: req.params.id },
    orderBy: { createdAt: "desc" },
    take: 100
  });
  res.json({ data: audit });
});

export default router;
