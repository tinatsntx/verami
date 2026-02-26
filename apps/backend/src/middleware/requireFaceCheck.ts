import type { RequestHandler } from "express";

import { isGodModeRequest } from "../services/godMode";
import { getFaceCheckState, isFaceCheckRequiredFor } from "../services/faceCheck";
import { AppError, asyncHandler } from "./errors";

export function requireFaceCheck(scope: "matching" | "messaging"): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }
    if (await isGodModeRequest(req)) {
      next();
      return;
    }

    const state = await getFaceCheckState(userId);
    if (!isFaceCheckRequiredFor(scope, state.mode)) {
      next();
      return;
    }
    if (state.status === "passed") {
      next();
      return;
    }

    throw new AppError(
      403,
      "FORBIDDEN",
      "Complete Face Check before using this feature.",
      {
        reason: "facecheck_required",
        mode: state.mode,
        status: state.status,
        scope,
      },
    );
  });
}
