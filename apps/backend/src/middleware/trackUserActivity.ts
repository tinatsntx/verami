import type { RequestHandler } from "express";

import { recordUserActivity } from "../services/userActivity";

export function trackUserActivity(): RequestHandler {
  return async (req, _res, next) => {
    if (req.user?.id) {
      recordUserActivity(req.user.id, req).catch((error) => {
        console.warn("[activity] failed to record activity", error);
      });
    }
    next();
  };
}
