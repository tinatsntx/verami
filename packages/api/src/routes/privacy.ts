import { Router } from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth";
import { prisma } from "../lib/prisma";

const router = Router();
const deletionSchema = z.object({
  reason: z.string().max(500).optional()
});

router.use(authMiddleware);

router.get("/privacy/consents/export", async (req, res, next) => {
  try {
    const rows = await prisma.consent.findMany({
      where: { userId: req.user!.sub },
      orderBy: { createdAt: "desc" }
    });
    res.json({
      data: rows.map((row) => ({
        id: row.id,
        type: row.type,
        textVersion: row.textVersion,
        createdAt: row.createdAt
      }))
    });
  } catch (error) {
    next(error);
  }
});

router.get("/privacy/data-deletion", async (req, res, next) => {
  try {
    const request = await prisma.dataDeletionRequest.findFirst({
      where: { userId: req.user!.sub },
      orderBy: { requestedAt: "desc" }
    });
    if (!request) {
      res.json({ data: null });
      return;
    }
    res.json({ data: request });
  } catch (error) {
    next(error);
  }
});

router.post("/privacy/data-deletion", async (req, res, next) => {
  try {
    const body = deletionSchema.parse(req.body ?? {});
    const existing = await prisma.dataDeletionRequest.findFirst({
      where: {
        userId: req.user!.sub,
        status: { in: ["pending", "in_review"] }
      },
      orderBy: { requestedAt: "desc" }
    });
    if (existing) {
      res.status(202).json({ data: existing, queued: true });
      return;
    }
    const created = await prisma.dataDeletionRequest.create({
      data: {
        userId: req.user!.sub,
        reason: body.reason ?? null,
        status: "pending"
      }
    });
    res.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

export default router;
