import { Router } from "express";

import { validate } from "../middleware/validate";
import {
  verificationStartSchema,
  verificationStatusQuerySchema,
  type VerificationStartInput,
} from "../schemas/verification";
import { prisma } from "../db/prisma";
import { verificationProvider, type StoredStatus } from "../verify";

export const router = Router();

router.post("/document/start", validate(verificationStartSchema), async (req, res) => {
  const { email, documentType } = req.body as VerificationStartInput;
  const normalizedEmail = email.toLowerCase();

  const user = await ensureVerificationConsent(normalizedEmail);
  if (!user) {
    return res.status(404).json({ ok: false, error: "user_not_found" });
  }

  if (!user.profile?.consentVerification) {
    return res.status(403).json({ ok: false, error: "verification_consent_required" });
  }

  let startResult: unknown = null;
  if (typeof verificationProvider.startCheck === "function") {
    startResult = await verificationProvider.startCheck({ email: normalizedEmail, documentType });
  }

  const fetchedStatus =
    typeof verificationProvider.getStatus === "function"
      ? await verificationProvider.getStatus(normalizedEmail)
      : null;

  const normalizedResult = normalizeStatus(startResult);
  const providerStatus: StoredStatus =
    fetchedStatus ??
    normalizedResult ?? {
      status: "pending",
      updatedAt: new Date().toISOString(),
    };

  await persistStatus(user.id, providerStatus);

  res.json({ ok: true, result: providerStatus });
});

router.get("/status", validate(verificationStatusQuerySchema, "query"), async (req, res) => {
  const { email } = req.query as { email: string };
  const normalizedEmail = email.toLowerCase();

  const user = await ensureVerificationConsent(normalizedEmail);
  if (!user) {
    return res.json({ ok: true, status: null });
  }

  if (!user.profile?.consentVerification) {
    return res.status(403).json({ ok: false, error: "verification_consent_required" });
  }

  const providerStatus =
    typeof verificationProvider.getStatus === "function"
      ? await verificationProvider.getStatus(normalizedEmail)
      : null;

  if (providerStatus) {
    await persistStatus(user.id, providerStatus);
  }

  res.json({ ok: true, status: providerStatus ?? null });
});

async function ensureVerificationConsent(email: string) {
  return prisma.user.findUnique({
    where: { email },
    include: { profile: true },
  });
}

async function persistStatus(userId: string, status: StoredStatus) {
  await prisma.verificationStatus.upsert({
    where: { userId },
    create: {
      userId,
      provider: "mock",
      status: status.status,
      reference: status.reference ?? "mock",
      redactedUrl: status.redactedUrl ?? null,
    },
    update: {
      status: status.status,
      reference: status.reference ?? "mock",
      redactedUrl: status.redactedUrl ?? null,
    },
  });
}

function normalizeStatus(input: unknown): StoredStatus | null {
  if (!input || typeof input !== "object") {
    return null;
  }
  const record = input as Record<string, unknown>;
  if (typeof record.status !== "string") {
    return null;
  }
  return {
    status: record.status as StoredStatus["status"],
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : new Date().toISOString(),
    reference: typeof record.reference === "string" ? record.reference : null,
    redactedUrl: typeof record.redactedUrl === "string" ? record.redactedUrl : null,
  };
}
