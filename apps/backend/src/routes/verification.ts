import { Router } from "express";

import { validate } from "../middleware/validate";
import {
  verificationStartSchema,
  verificationStatusQuerySchema,
} from "@duet/shared";
import { prisma } from "../db/prisma";
import { verificationProvider } from "../verify";

export const router = Router();

router.post("/document/start", validate(verificationStartSchema), async (req, res) => {
  const { email, documentType } = req.body;
  const normalizedEmail = email.toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: { profile: true },
  });

  if (!user?.profile?.consentVerification) {
    return res.status(403).json({ ok: false, error: "verification_consent_required" });
  }

  const result = await verificationProvider.startCheck({
    userId: user.id,
    email: normalizedEmail,
    documentType,
  });

  await prisma.verificationStatus.upsert({
    where: { userId: user.id },
    create: {
      userId: user.id,
      provider: "mock",
      status: result.status,
      reference: result.reference,
      redactedUrl: result.redactedUrl,
    },
    update: {
      status: result.status,
      reference: result.reference,
      redactedUrl: result.redactedUrl,
    },
  });

  res.json({ ok: true, result });
});

router.get("/status", validate(verificationStatusQuerySchema, "query"), async (req, res) => {
  const { email } = req.query as { email: string };
  const normalizedEmail = email.toLowerCase();

  const status = await prisma.verificationStatus.findFirst({
    where: { user: { email: normalizedEmail } },
  });

  if (!status) {
    return res.json({ ok: true, status: null });
  }

  res.json({ ok: true, status });
});