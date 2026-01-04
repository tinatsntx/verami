// file: src/middleware/requireLaunchGate.ts
import type { NextFunction, Request, Response } from 'express';
import { launchGateConfig } from '../config/launchGate';

const normalizeRiskFlags = (value: unknown): string[] => {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === 'string');
  }
  return [];
};

export const requireLaunchGate = () => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }

    const launchMode = req.user.launchMode ?? null;

    if (!launchMode || launchMode === 'UNKNOWN') {
      res.status(428).json({
        ok: false,
        code: 'GEO_REQUIRED',
        pilotRegionName: launchGateConfig.pilotRegionName
      });
      return;
    }

    if (launchMode !== 'IN_PILOT') {
      res.status(403).json({
        ok: false,
        code: 'OUT_OF_PILOT',
        pilotRegionName: launchGateConfig.pilotRegionName,
        waitlistUrl: '/waitlist'
      });
      return;
    }

    next();
  };
};

export const requireHighTrust = () => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ ok: false, error: 'unauthorized' });
      return;
    }

    const riskFlags = normalizeRiskFlags(req.user.launchRiskFlags);
    if (riskFlags.includes('GPS_IP_MISMATCH')) {
      res.status(403).json({
        ok: false,
        code: 'ADDITIONAL_VERIFICATION_REQUIRED'
      });
      return;
    }

    next();
  };
};
