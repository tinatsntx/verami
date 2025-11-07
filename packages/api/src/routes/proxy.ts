import { Router } from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth";
import { requireFlag } from "../middleware/requireFlag";
import { createProxySession, closeProxySession } from "../services/proxyService";

const router = Router();
const createSchema = z.object({
  matchId: z.string()
});

router.use(authMiddleware, requireFlag("masked_pstn_v1"));

router.post("/proxy/sessions", async (req, res, next) => {
  try {
    const body = createSchema.parse(req.body);
    const session = await createProxySession(body.matchId, req.user!.sub);
    res.status(201).json({ data: session });
  } catch (error) {
    next(error);
  }
});

router.delete("/proxy/sessions/:id", async (req, res, next) => {
  try {
    await closeProxySession(req.params.id, req.user!.sub);
    res.status(204).send();
  } catch (error) {
    next(error);
  }
});

export default router;
