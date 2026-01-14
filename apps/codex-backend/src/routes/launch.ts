// file: src/routes/launch.ts
import { Router } from 'express';
import { z } from 'zod';

import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { optionalAuthenticate } from '../middleware/auth';
import { launchGateConfig } from '../config/launchGate';
import { evaluateLaunchGate } from '../services/launchGate';
import { lookupIpGeo } from '../services/ipGeo';
import { getRequestIp } from '../services/requestIp';

const router = Router();

router.use(optionalAuthenticate);

const geoCheckSchema = z
  .object({
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    accuracyMeters: z.number().finite().nullable().optional(),
    zip: z.string().trim().nullable().optional()
  })
  .strict();

const statusSchema = z
  .object({
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    accuracyMeters: z.number().finite().nullable().optional(),
    zip: z.string().trim().nullable().optional(),
    inviteCode: z.string().trim().min(6).nullable().optional()
  })
  .strict();

const waitlistSchema = z
  .object({
    email: z.string().trim().email().nullable().optional(),
    phone: z.string().trim().min(5).nullable().optional(),
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    zip: z.string().trim().nullable().optional(),
    source: z.enum(['landing', 'app', 'unknown']).optional()
  })
  .strict();

const normalizeEmail = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length ? trimmed : null;
};

const normalizePhone = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const truncateCoord = (value: number | null | undefined): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Number.parseFloat(value.toFixed(3));
};

const parseLaunchMode = (value: string | undefined) => {
  const normalized = (value ?? '').trim().toUpperCase();
  if (normalized === 'WAITLIST_ONLY' || normalized === 'INVITE_ONLY' || normalized === 'PUBLIC') {
    return normalized;
  }
  return 'PUBLIC';
};

router.get('/status', async (_req, res) => {
  const mode = parseLaunchMode(process.env.LAUNCH_MODE_DEFAULT);
  const regionKey = (process.env.PILOT_REGION_KEY ?? 'dfw').trim().toLowerCase();
  res.json({
    regionKey,
    name: launchGateConfig.pilotRegionName,
    mode,
    inviteRequired: mode === 'INVITE_ONLY',
    radiusMiles: launchGateConfig.pilotRadiusMiles
  });
});

router.post('/status', async (req, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'invalid_payload' });
    return;
  }

  const mode = parseLaunchMode(process.env.LAUNCH_MODE_DEFAULT);
  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);

  const decision = evaluateLaunchGate({
    lat: parsed.data.lat ?? null,
    lng: parsed.data.lng ?? null,
    accuracyMeters: parsed.data.accuracyMeters ?? null,
    zip: parsed.data.zip ?? null,
    ipGeo
  });

  const inviteRequired = mode === 'INVITE_ONLY';
  const inviteAccepted = false;
  let allowed = false;
  let needsWaitlist = false;
  let reason = 'UNKNOWN';

  if (mode === 'WAITLIST_ONLY') {
    allowed = false;
    needsWaitlist = true;
    reason = 'WAITLIST_ONLY';
  } else if (decision.mode === 'IN_PILOT') {
    if (inviteRequired && !inviteAccepted) {
      allowed = false;
      needsWaitlist = false;
      reason = 'INVITE_REQUIRED';
    } else {
      allowed = true;
      needsWaitlist = false;
      reason = 'IN_PILOT';
    }
  } else if (decision.mode === 'OUT_OF_PILOT') {
    allowed = false;
    needsWaitlist = true;
    reason = 'OUT_OF_PILOT';
  } else {
    allowed = false;
    needsWaitlist = false;
    reason = 'GEO_REQUIRED';
  }

  const recommendedNextStep = allowed ? 'CONTINUE' : needsWaitlist ? 'JOIN_WAITLIST' : 'REQUEST_GEO';
  const reasonCodes = Array.from(
    new Set([
      ...decision.reasonCodes,
      ...(parsed.data.inviteCode ? [inviteAccepted ? 'INVITE_ACCEPTED' : 'INVITE_REJECTED'] : [])
    ])
  );

  res.json({
    allowed,
    mode: decision.mode,
    reason,
    needsWaitlist,
    inviteAccepted,
    riskFlags: decision.riskFlags,
    reasonCodes,
    recommendedNextStep,
    pilotRegionName: decision.pilotRegionName
  });
});

router.post('/geo-check', async (req, res) => {
  const parsed = geoCheckSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'invalid_payload' });
    return;
  }

  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);

  const decision = evaluateLaunchGate({
    lat: parsed.data.lat ?? null,
    lng: parsed.data.lng ?? null,
    accuracyMeters: parsed.data.accuracyMeters ?? null,
    zip: parsed.data.zip ?? null,
    ipGeo
  });

  if (req.user?.id) {
    try {
      await prisma.user.update({
        where: { id: req.user.id },
        data: {
          launchMode: decision.mode,
          launchCheckedAt: new Date(),
          launchRiskFlags: decision.riskFlags
        }
      });
    } catch (error) {
      logger.warn('[launch] failed to persist user launch state', { error });
    }
  }

  const requestId =
    (typeof req.headers['x-request-id'] === 'string' && req.headers['x-request-id']) ||
    (typeof req.headers['x-amzn-trace-id'] === 'string' && req.headers['x-amzn-trace-id']) ||
    null;

  logger.info('[launch] geo-check', {
    requestId,
    userId: req.user?.id ?? null,
    ipCountry: ipGeo?.country ?? null,
    gpsInPilot: decision.reasonCodes.includes('GPS_IN_PILOT'),
    ipInUS: ipGeo?.country ? ipGeo.country.toUpperCase() === 'US' : null,
    riskFlags: decision.riskFlags,
    reasonCodes: decision.reasonCodes
  });

  res.json({
    ok: true,
    allowed: decision.allowed,
    mode: decision.mode,
    pilotRegionName: launchGateConfig.pilotRegionName,
    reasonCodes: decision.reasonCodes,
    riskFlags: decision.riskFlags,
    recommendedNextStep: decision.recommendedNextStep
  });
});

router.post('/waitlist', async (req, res) => {
  const parsed = waitlistSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'invalid_payload' });
    return;
  }

  const email = normalizeEmail(parsed.data.email ?? null);
  const phone = normalizePhone(parsed.data.phone ?? null);
  if (!email && !phone) {
    res.status(400).json({ ok: false, error: 'missing_contact' });
    return;
  }

  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);
  const latTrunc = truncateCoord(parsed.data.lat ?? null);
  const lngTrunc = truncateCoord(parsed.data.lng ?? null);

  await prisma.waitlistEntry.create({
    data: {
      email,
      phone,
      source: parsed.data.source ?? 'unknown',
      ip: ipGeo?.ip ?? ip ?? null,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
      ipCountry: ipGeo?.country ?? null,
      ipRegion: ipGeo?.region ?? null,
      ipCity: ipGeo?.city ?? null,
      latTrunc,
      lngTrunc,
      zip: parsed.data.zip ?? null
    }
  });

  res.json({ ok: true });
});

export default router;
