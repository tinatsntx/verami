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
import { intakeDraftStore } from "../services/intakeDraftStore";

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
const emailSchema = z.object({ email: z.string().email() });

const toInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const normalizeEmail = (value?: string | null) => {
  if (!value) return null;
  return value.trim().toLowerCase();
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

async function purgeUserAssociations(params: { userId: string; email?: string | null }) {
  const { userId } = params;
  const normalizedEmail = normalizeEmail(params.email);

  await prisma.matchMessage.deleteMany({ where: { senderId: userId } });
  await prisma.report.deleteMany({ where: { OR: [{ reporter: userId }, { reported: userId }] } });
  await prisma.feedback.deleteMany({ where: { fromUser: userId } });
  await prisma.dateStake.deleteMany({ where: { OR: [{ initiatorId: userId }, { counterpartId: userId }] } });
  await prisma.stake.deleteMany({ where: { userId } });
  await prisma.stakeIntent.deleteMany({ where: { userId } });
  await prisma.match.deleteMany({ where: { OR: [{ a: userId }, { b: userId }] } });
  await prisma.paypalSubscription.deleteMany({ where: { userId } });
  await prisma.selfieVerificationSession.deleteMany({ where: { userId } });
  await prisma.verificationStatus.deleteMany({ where: { userId } });
  await prisma.phoneVerification.deleteMany({ where: { userId } });
  await prisma.profileEmbedding.deleteMany({ where: { userId } });
  await prisma.preferences.deleteMany({ where: { userId } });
  await prisma.valuesMap.deleteMany({ where: { userId } });
  await prisma.profile.deleteMany({ where: { userId } });
  await prisma.adminVerification.deleteMany({ where: { userId } });
  await prisma.adminDispute.deleteMany({ where: { OR: [{ userId }, { counterpartyId: userId }] } });

  if (normalizedEmail) {
    await prisma.matchFeedback.deleteMany({ where: { email: normalizedEmail } });
    await prisma.otpToken.deleteMany({ where: { email: normalizedEmail } });
    await prisma.conciergeSnapshot.deleteMany({ where: { email: normalizedEmail } });
    intakeDraftStore.clear(normalizedEmail);
  }
}

async function resetUserData(params: { userId: string; email?: string | null }) {
  const { userId } = params;
  const normalizedEmail = normalizeEmail(params.email);

  await prisma.$transaction(async (tx) => {
    await tx.matchMessage.deleteMany({ where: { senderId: userId } });
    await tx.report.deleteMany({ where: { OR: [{ reporter: userId }, { reported: userId }] } });
    await tx.feedback.deleteMany({ where: { fromUser: userId } });
    await tx.dateStake.deleteMany({ where: { OR: [{ initiatorId: userId }, { counterpartId: userId }] } });
    await tx.stake.deleteMany({ where: { userId } });
    await tx.stakeIntent.deleteMany({ where: { userId } });
    await tx.match.deleteMany({ where: { OR: [{ a: userId }, { b: userId }] } });
    await tx.paypalSubscription.deleteMany({ where: { userId } });
    await tx.selfieVerificationSession.deleteMany({ where: { userId } });
    await tx.verificationStatus.deleteMany({ where: { userId } });
    await tx.phoneVerification.deleteMany({ where: { userId } });
    await tx.profileEmbedding.deleteMany({ where: { userId } });
    await tx.preferences.deleteMany({ where: { userId } });
    await tx.valuesMap.deleteMany({ where: { userId } });
    await tx.profile.deleteMany({ where: { userId } });
    await tx.adminVerification.deleteMany({ where: { userId } });
    await tx.adminDispute.deleteMany({ where: { OR: [{ userId }, { counterpartyId: userId }] } });
    if (normalizedEmail) {
      await tx.matchFeedback.deleteMany({ where: { email: normalizedEmail } });
      await tx.otpToken.deleteMany({ where: { email: normalizedEmail } });
      await tx.conciergeSnapshot.deleteMany({ where: { email: normalizedEmail } });
    }

    await tx.user.update({
      where: { id: userId },
      data: {
        verified: false,
        verifiedAt: null,
        verificationEmailSentAt: null,
        phone: null,
        phoneNumber: null,
        phoneVerified: false,
        phoneVerifiedAt: null,
        phoneCarrierType: null,
        phoneCarrierName: null,
        selfieStatus: "none",
        selfieUrl: null,
        selfieUploadedAt: null,
        selfieReviewReason: null,
        selfieLastCheckedAt: null,
        isVerifiedToday: false,
        verificationRefreshedAt: null,
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        stripeDefaultPaymentMethodId: null,
        paypalSubscriptionId: null,
        paypalPayerId: null,
        planStatus: "inactive",
        passwordHash: null,
      },
    });
  });

  if (normalizedEmail) {
    intakeDraftStore.clear(normalizedEmail);
  }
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
    where: { selfieStatus: { in: ["pending", "needs_manual_review"] } },
    select: {
      id: true,
      email: true,
      selfieUploadedAt: true,
      selfieStatus: true,
      selfieReviewReason: true,
      selfieLastCheckedAt: true,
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
    if (selfie.url) {
      res.json({ url: selfie.url });
      return;
    }
    res.setHeader("Content-Type", selfie.contentType || "image/jpeg");
    res.send(selfie.data);
  } catch (error: any) {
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

// Users -----------------------------------------------------------------------
router.get("/users", async (req, res) => {
  const limit = toInt(req.query.limit as string | undefined, 50);
  const query = (req.query.query as string | undefined)?.trim();

  const where: Prisma.UserWhereInput = {};
  if (query) {
    const or: Prisma.UserWhereInput[] = [
      { email: { contains: query, mode: "insensitive" } as Prisma.StringFilter<"User"> },
      { phone: { contains: query } as Prisma.StringNullableFilter<"User"> },
      { phoneNumber: { contains: query } as Prisma.StringNullableFilter<"User"> },
    ];
    if (UUID_PATTERN.test(query)) {
      or.push({ id: query });
    }
    where.OR = or;
  }

  const users = await prisma.user.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      email: true,
      verified: true,
      verifiedAt: true,
      phone: true,
      phoneNumber: true,
      phoneVerified: true,
      phoneVerifiedAt: true,
      selfieStatus: true,
      selfieUploadedAt: true,
      planStatus: true,
      createdAt: true,
    },
  });

  res.json({ items: users });
});

router.post(
  "/users/:id/reset",
  validateResource({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const userId = req.params.id;
    const actor = (req as any).adminUser as string;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ error: "not_found" });
    }

    await resetUserData({ userId, email: user.email });
    const after = await prisma.user.findUnique({ where: { id: userId } });

    await writeAudit({
      actor,
      action: "user.reset",
      entityType: "user",
      entityId: userId,
      before: user,
      after: after ?? undefined,
      requestId: (req as any).requestId,
      payloadSummary: { userId }
    });

    res.json({ ok: true });
  }),
);

router.post(
  "/users/reset-by-email",
  validateResource({ body: emailSchema }),
  asyncHandler(async (req, res) => {
    const { email } = emailSchema.parse(req.body ?? {});
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      return res.status(400).json({ error: "invalid_email" });
    }
    const actor = (req as any).adminUser as string;

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      return res.status(404).json({ error: "not_found" });
    }

    await resetUserData({ userId: user.id, email: user.email });
    const after = await prisma.user.findUnique({ where: { id: user.id } });

    await writeAudit({
      actor,
      action: "user.reset",
      entityType: "user",
      entityId: user.id,
      before: user,
      after: after ?? undefined,
      requestId: (req as any).requestId,
      payloadSummary: { userId: user.id, email: normalizedEmail }
    });

    res.json({ ok: true });
  }),
);

router.post(
  "/users/:id/delete",
  validateResource({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const userId = req.params.id;
    const actor = (req as any).adminUser as string;

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ error: "not_found" });
    }

    await purgeUserAssociations({ userId: user.id, email: user.email });
    await prisma.user.delete({ where: { id: user.id } });

    await writeAudit({
      actor,
      action: "user.delete",
      entityType: "user",
      entityId: user.id,
      before: user,
      requestId: (req as any).requestId,
      payloadSummary: { userId: user.id, email: normalizeEmail(user.email) }
    });

    res.json({ ok: true });
  }),
);

router.post(
  "/users/delete-by-email",
  validateResource({ body: emailSchema }),
  asyncHandler(async (req, res) => {
    const { email } = emailSchema.parse(req.body ?? {});
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      return res.status(400).json({ error: "invalid_email" });
    }
    const actor = (req as any).adminUser as string;

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user) {
      return res.status(404).json({ error: "not_found" });
    }

    await purgeUserAssociations({ userId: user.id, email: user.email });
    await prisma.user.delete({ where: { id: user.id } });

    await writeAudit({
      actor,
      action: "user.delete",
      entityType: "user",
      entityId: user.id,
      before: user,
      requestId: (req as any).requestId,
      payloadSummary: { userId: user.id, email: normalizedEmail }
    });

    res.json({ ok: true });
  }),
);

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
