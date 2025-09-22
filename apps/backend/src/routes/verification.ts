import { Router } from "express";

import { validate } from "../middleware/validate";
import {
  verificationStartSchema,
  verificationStatusQuerySchema,
  type VerificationStartInput,
} from "../schemas/verification";
import { prisma } from "../db/prisma";
import { getDocumentStatus, startDocumentCheck, type StoredStatus } from "../verify";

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

  await startDocumentCheck(normalizedEmail, documentType);

  const providerStatus =
    (await getDocumentStatus(normalizedEmail)) ?? ({ status: "pending", updatedAt: new Date().toISOString() } as StoredStatus);

  await persistStatus(user.id, providerStatus);

  res.json({ ok: true });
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

  const providerStatus = await getDocumentStatus(normalizedEmail);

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
      reference: "mock",
      redactedUrl: null,
    },
    update: {
      status: status.status,
      reference: "mock",
      redactedUrl: null,
    },
  });
}
