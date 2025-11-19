import { Router } from "express";
import { prisma } from "../lib/prisma";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth";
import { requireCsrf } from "../middleware/requireCsrf";
import { requireRecentReauth } from "../middleware/requireRecentReauth";
import { featureFlags } from "../featureFlags/sdk";
import {
  requestAccountDeletion,
  ensureDeletionKillSwitch,
  AccountDeletionError
} from "../services/accountDeletionService";

const router = Router();
const requestSchema = z.object({
  reason: z.string().max(500).optional()
});
router.use(authMiddleware);

router.get("/account/deletion/status", async (req, res) => {
  const userId = req.user!.sub;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { accountStatus: true, deletionExecutableAt: true, deletionRequestedAt: true, deletedAt: true }
  });
  res.json({ data: user });
});

router.post("/account/deletion/request", requireCsrf, requireRecentReauth, async (req, res, next) => {
  const flagEnabled = await featureFlags.isEnabled("account_deletion_self_serve_enabled");
  if (!flagEnabled) {
    res.status(403).json({ error: "FEATURE_DISABLED" });
    return;
  }
  try {
    ensureDeletionKillSwitch();
    const payload = requestSchema.parse(req.body ?? {});
    const result = await requestAccountDeletion(req.user!.sub, req.user!.sub, payload.reason);
    res.status(202).json({ data: result });
  } catch (error) {
    if (error instanceof AccountDeletionError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    next(error);
  }
});

export default router;
