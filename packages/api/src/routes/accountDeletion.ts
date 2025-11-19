import { NextFunction, Request, Response, Router } from "express";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth";
import { requireCsrf } from "../middleware/requireCsrf";
import { requireRecentReauth } from "../middleware/requireRecentReauth";
import { featureFlags } from "../featureFlags/sdk";
import {
  AccountDeletionError,
  cancelAccountDeletion,
  ensureDeletionKillSwitch,
  getAccountDeletionState,
  requestAccountDeletion
} from "../services/accountDeletionService";
import { issueReauthProof } from "../lib/reauth";
import { env } from "../config/env";

const router = Router();

const requestSchema = z.object({
  reason: z.string().max(500).optional()
});

const reauthSchema = z.object({
  confirmText: z.string().min(3)
});

const forceSchema = z.object({
  userId: z.string().uuid(),
  reason: z.string().max(500).optional(),
  actor: z.string().optional()
});

async function ensureFeatureEnabled() {
  const enabled = await featureFlags.isEnabled("account_deletion_self_serve_enabled");
  if (!enabled) {
    throw new AccountDeletionError("FEATURE_DISABLED", 403);
  }
}

router.post("/internal/account/deletion/force", async (req, res) => {
  if (!env.ACCOUNT_DELETION_FORCE_TOKEN) {
    res.status(501).json({ error: "FORCE_PATH_DISABLED" });
    return;
  }
  const token = req.header("x-service-token");
  if (token !== env.ACCOUNT_DELETION_FORCE_TOKEN) {
    res.status(403).json({ error: "FORBIDDEN" });
    return;
  }
  if (env.ACCOUNT_DELETION_FORCE_IPS.length) {
    const remoteIp = (req.ip ?? "").replace(/^::ffff:/, "");
    if (!env.ACCOUNT_DELETION_FORCE_IPS.includes(remoteIp)) {
      res.status(403).json({ error: "FORBIDDEN" });
      return;
    }
  }
  try {
    const payload = forceSchema.parse(req.body ?? {});
    const state = await requestAccountDeletion(payload.userId, payload.actor ?? "system", payload.reason, { force: true });
    res.status(202).json({ data: state });
  } catch (error) {
    if (error instanceof AccountDeletionError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    throw error;
  }
});

router.use(authMiddleware);

router.get("/account/deletion/status", async (req, res, next) => {
  try {
    const state = await getAccountDeletionState(req.user!.sub);
    res.json({ data: state });
  } catch (error) {
    next(error);
  }
});

router.get("/v1/account/deletion-requests/current", async (req, res, next) => {
  try {
    const state = await getAccountDeletionState(req.user!.sub);
    res.json({ data: state });
  } catch (error) {
    next(error);
  }
});

router.post("/v1/account/deletion-requests/reauth", requireCsrf, async (req, res) => {
  const body = reauthSchema.parse(req.body ?? {});
  if (body.confirmText.trim().toUpperCase() !== "DELETE") {
    res.status(400).json({ error: "CONFIRMATION_TEXT_MISMATCH" });
    return;
  }
  const issued = issueReauthProof(req.user!.sub, Date.now());
  res.json({ data: issued });
});

async function handleRequestDeletion(req: Request, res: Response, next: NextFunction) {
  try {
    await ensureFeatureEnabled();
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
}

router.post("/v1/account/deletion-requests", requireCsrf, requireRecentReauth, handleRequestDeletion);
router.post("/account/deletion/request", requireCsrf, requireRecentReauth, handleRequestDeletion);

async function handleCancel(req: Request, res: Response, next: NextFunction) {
  try {
    await ensureFeatureEnabled();
    const state = await cancelAccountDeletion(req.user!.sub, req.user!.sub);
    res.json({ data: state });
  } catch (error) {
    if (error instanceof AccountDeletionError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    next(error);
  }
}

router.post("/v1/account/deletion-requests/cancel", requireCsrf, requireRecentReauth, handleCancel);

export default router;
