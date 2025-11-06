import { NextFunction, Request, Response } from "express";
import { FeatureFlagSDK, FlagName, featureFlags } from "../featureFlags/sdk";

export function requireFlag(flag: FlagName, sdk: FeatureFlagSDK = featureFlags) {
  return async (_req: Request, res: Response, next: NextFunction) => {
    const enabled = await sdk.isEnabled(flag);
    if (!enabled) {
      res.status(403).json({ error: "Feature not enabled" });
      return;
    }
    next();
  };
}
