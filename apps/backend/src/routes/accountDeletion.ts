import { Router, type Request } from "express";
import { z } from "zod";

import { asyncHandler, AppError } from "../middleware/errors";
import {
  cancelAccountDeletionRequest,
  fetchAccountDeletionState,
  fetchExportDownloadPayload,
  fetchLatestDataExportStatus,
  issueDeletionReauthProof,
  requestAccountDeletion,
  requestDataExport,
  verifyDeletionReauthProof,
  type PrivacyReauthIntent,
} from "../services/accountDeletionService";

export const accountDeletionRouter = Router();

const deletionRequestSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

const reauthRequestSchema = z
  .object({
    confirmText: z.string().trim().optional(),
    password: z.string().trim().optional(),
    totp: z.string().trim().optional(),
    intent: z.enum(["deletion", "export", "cancel_deletion"]).default("deletion"),
  })
  .strict();

function requireDeletionReauth(req: Request, intent: PrivacyReauthIntent): void {
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "unauthorized");
  }
  const timestamp = req.get("x-session-reauth") ?? undefined;
  const signature = req.get("x-session-reauth-signature") ?? undefined;
  verifyDeletionReauthProof(userId, timestamp, signature, intent);
}

accountDeletionRouter.get(
  "/deletion-requests/current",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "unauthorized");
    }
    const state = await fetchAccountDeletionState(userId);
    res.json({ data: state });
  }),
);

accountDeletionRouter.post(
  "/deletion-requests/reauth",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "unauthorized");
    }
    const payload = reauthRequestSchema.parse(req.body ?? {});
    if (payload.intent === "deletion") {
      if (!payload.confirmText || payload.confirmText.toUpperCase() !== "DELETE") {
        throw new AppError(400, "confirm_text_mismatch", "Type DELETE to confirm account deletion.");
      }
    }

    const proof = issueDeletionReauthProof(userId, payload.intent);
    res.json({ data: proof });
  }),
);

accountDeletionRouter.post(
  "/deletion-requests",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "unauthorized");
    }
    requireDeletionReauth(req, "deletion");
    const payload = deletionRequestSchema.parse(req.body ?? {});
    const state = await requestAccountDeletion(userId, payload.reason);
    res.status(202).json({ data: state });
  }),
);

accountDeletionRouter.post(
  "/deletion-requests/cancel",
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "unauthorized");
    }
    requireDeletionReauth(req, "cancel_deletion");
    const state = await cancelAccountDeletionRequest(userId);
    res.json({ data: state });
  }),
);

accountDeletionRouter.get(
  "/deletion-export",
  asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "unauthorized");
    }
    const state = await fetchLatestDataExportStatus(userId);
    res.json({ data: state });
  }),
);

accountDeletionRouter.post(
  "/deletion-export",
  asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "unauthorized");
    }
    requireDeletionReauth(req, "export");
    const state = await requestDataExport(userId);
    res.status(201).json({ data: state });
  }),
);

accountDeletionRouter.get(
  "/deletion-export/download/:token",
  asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "unauthorized");
    }
    const token = req.params.token;
    if (!token || token.length < 12) {
      throw new AppError(404, "not_found");
    }
    const download = await fetchExportDownloadPayload(userId, token);
    if (!download) {
      throw new AppError(404, "not_found");
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${download.fileName}"`);
    res.send(download.payload);
  }),
);
