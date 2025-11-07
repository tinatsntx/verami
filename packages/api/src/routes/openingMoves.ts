import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { authMiddleware } from "../middleware/auth";
import { requireFlag } from "../middleware/requireFlag";
import { publishEvent } from "../events/eventBus";
import { experimentSDK } from "../experiments/sdk";

const router = Router();
router.use(authMiddleware, requireFlag("opening_moves_v1"));

const upsertSchema = z.object({
  promptText: z.string().min(3).max(280),
  idx: z.number().int().min(0).optional()
});

router.get("/opening-moves", async (req, res) => {
  const moves = await prisma.openingMove.findMany({
    where: { userId: req.user!.sub },
    orderBy: { idx: "asc" }
  });
  const variant = await experimentSDK.assign(req.user!.sub, "opening_moves_copy").catch(() => "control");
  res.json({ data: moves, meta: { variant } });
});

router.post("/opening-moves", async (req, res) => {
  const parsed = upsertSchema.parse(req.body);
  const existing = await prisma.openingMove.findMany({
    where: { userId: req.user!.sub },
    select: { idx: true }
  });
  const idx =
    parsed.idx ??
    (existing.length ? Math.max(...existing.map((entry) => entry.idx)) + 1 : 0);
  const created = await prisma.openingMove.create({
    data: {
      userId: req.user!.sub,
      promptText: parsed.promptText,
      idx
    }
  });
  publishEvent("opening_move_saved", {
    userId: req.user!.sub,
    openingMoveId: created.id,
    action: "create"
  });
  res.status(201).json({ data: created });
});

router.put("/opening-moves/:id", async (req, res) => {
  const parsed = upsertSchema.parse(req.body);
  const move = await prisma.openingMove.findFirst({
    where: { id: req.params.id, userId: req.user!.sub }
  });
  if (!move) {
    res.status(404).json({ error: "Opening move not found" });
    return;
  }
  const idx = parsed.idx ?? move.idx;
  const updated = await prisma.openingMove.update({
    where: { id: move.id },
    data: {
      promptText: parsed.promptText,
      idx
    }
  });
  publishEvent("opening_move_saved", {
    userId: req.user!.sub,
    openingMoveId: updated.id,
    action: "update"
  });
  res.json({ data: updated });
});

router.delete("/opening-moves/:id", async (req, res) => {
  const move = await prisma.openingMove.findFirst({
    where: { id: req.params.id, userId: req.user!.sub }
  });
  if (!move) {
    res.status(404).json({ error: "Opening move not found" });
    return;
  }
  await prisma.openingMove.delete({ where: { id: move.id } });
  res.status(204).send();
});

export default router;
