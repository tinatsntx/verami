import type { RequestHandler } from "express";

import { recordUserActivity } from "../services/userActivity";
import { asyncHandler } from "./errors";

export function trackUserActivity(): RequestHandler {
  return asyncHandler(async (req, _res, next) => {
    if (req.user?.id) {
      recordUserActivity(req.user.id, req).catch((error) => {
        console.warn("[activity] failed to record activity", error);
      });
    }
    next();
  });
}
