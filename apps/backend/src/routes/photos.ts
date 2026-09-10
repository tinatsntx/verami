import { openAIErrorReason } from "@duet/conversational-profiler";
import { Router, type RequestHandler } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../db/prisma";
import { analyzePhotoTags } from "../ai/photoTags";
import { asyncHandler } from "../middleware/errors";
import { validate } from "../middleware/validate";
import {
  assertAuthenticatedAccountEmail,
  requireAuthenticatedAccount,
} from "../services/authenticatedAccount";

export const router = Router();

const photoAnalyzeSchema = z
  .object({
    imageUrl: z.string().trim().url().max(2_000_000),
    email: z.string().trim().email().max(254).optional(),
  })
  .strict();

const photoAnalyzeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const userId = (req as { user?: { id?: string } }).user?.id;
    return userId ? `user:${userId}` : ipKeyGenerator(req.ip ?? "unknown");
  },
}) as unknown as RequestHandler;

async function upsertPhotoTags(email: string, tags: any) {
  const row = await prisma.conciergeSnapshot.findUnique({ where: { email } }).catch(() => null);
  const data: any = row?.data || {};
  const next = { ...data, photoTags: { ...(data.photoTags || {}), ...tags } };
  if (row) {
    await prisma.conciergeSnapshot.update({ where: { email }, data: { data: next } });
  } else {
    await prisma.conciergeSnapshot.create({ data: { email, data: next } });
  }
}

router.post("/analyze-url", photoAnalyzeLimiter, validate(photoAnalyzeSchema), asyncHandler(async (req, res) => {
  const account = await requireAuthenticatedAccount(req);
  const { imageUrl, email } = req.body as z.infer<typeof photoAnalyzeSchema>;
  if (email !== undefined) {
    assertAuthenticatedAccountEmail(account, email);
  }

  try {
    const clean = await analyzePhotoTags(imageUrl);

    await upsertPhotoTags(account.email, clean);

    res.json({ ok: true, tags: clean });
  } catch (err: any) {
    console.error("photo analyze-url error", { reason: openAIErrorReason(err) });
    res.status(500).json({ ok: false, error: "server error" });
  }
}));
