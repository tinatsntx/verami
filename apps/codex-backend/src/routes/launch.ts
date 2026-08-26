// file: src/routes/launch.ts
import { Router } from 'express';
import { z } from 'zod';

import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { optionalAuthenticate } from '../middleware/auth';
import { launchGateConfig } from '../config/launchGate';
import { evaluateLaunchGate, isTexasStatewideLaunch } from '../services/launchGate';
import { lookupIpGeo } from '../services/ipGeo';
import { getRequestIp } from '../services/requestIp';

const router = Router();

router.use(optionalAuthenticate);

const geoCheckSchema = z
  .object({
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    accuracyMeters: z.number().finite().nullable().optional(),
    zip: z.string().trim().nullable().optional(),
    city: z.string().trim().nullable().optional(),
    state: z.string().trim().nullable().optional()
  })
  .strict();

const statusSchema = z
  .object({
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    accuracyMeters: z.number().finite().nullable().optional(),
    zip: z.string().trim().nullable().optional(),
    city: z.string().trim().nullable().optional(),
    state: z.string().trim().nullable().optional(),
    inviteCode: z.string().trim().min(6).nullable().optional()
  })
  .strict();

const waitlistSchema = z
  .object({
    email: z.string().trim().email().nullable().optional(),
    phone: z.string().trim().min(5).nullable().optional(),
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    accuracyMeters: z.number().finite().nullable().optional(),
    zip: z.string().trim().nullable().optional(),
    city: z.string().trim().nullable().optional(),
    state: z.string().trim().nullable().optional(),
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

const effectiveLaunchMode = () =>
  isTexasStatewideLaunch(launchGateConfig)
    ? 'PUBLIC'
    : launchGateConfig.defaultLaunchMode ?? parseLaunchMode(process.env.LAUNCH_MODE_DEFAULT);

const isTexasPublicBeta = () => isTexasStatewideLaunch(launchGateConfig);

const statusCoverage = () => (isTexasPublicBeta() ? 'STATEWIDE' : 'RADIUS');

router.get('/status', async (_req, res) => {
  const mode = effectiveLaunchMode();
  const regionKey = launchGateConfig.pilotRegionKey;
  res.json({
    regionKey,
    name: launchGateConfig.pilotRegionName,
    mode,
    // The Texas beta is always public, enabled, unpaused, and uncapped even
    // when stale launch-control environment values are still present.
    regionEnabled: launchGateConfig.regionEnabled,
    enabled: launchGateConfig.regionEnabled,
    admitsPaused: launchGateConfig.admitsPaused,
    invitesPaused: launchGateConfig.invitesPaused,
    newMemberDailyCap: launchGateConfig.newMemberDailyCap,
    activeMemberCap: launchGateConfig.activeMemberCap,
    fallbackMessage: launchGateConfig.fallbackMessage,
    inviteRequired: mode === 'INVITE_ONLY',
    radiusMiles: launchGateConfig.pilotRadiusMiles,
    statewide: launchGateConfig.pilotRegionKey === 'texas',
    stateCodes: launchGateConfig.pilotStateCodes,
    coverage: statusCoverage()
  });
});

router.post('/status', async (req, res) => {
  const parsed = statusSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'invalid_payload' });
    return;
  }

  const mode = effectiveLaunchMode();
  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);

  const decision = evaluateLaunchGate({
    lat: parsed.data.lat ?? null,
    lng: parsed.data.lng ?? null,
    accuracyMeters: parsed.data.accuracyMeters ?? null,
    zip: parsed.data.zip ?? null,
    city: parsed.data.city ?? null,
    state: parsed.data.state ?? null,
    ipGeo
  });

  const inviteRequired = mode === 'INVITE_ONLY';
  const inviteAccepted = false;
  const existingPilotAdmission = req.user?.launchMode === 'IN_PILOT';
  const texasPublicBeta = isTexasPublicBeta();
  let allowed = false;
  let needsWaitlist = false;
  let reason = 'UNKNOWN';

  if (existingPilotAdmission) {
    // Admission is durable for returning members. Environment controls apply
    // only to new admissions and must not strand an already admitted member.
    allowed = true;
    needsWaitlist = false;
    reason = 'EXISTING_PILOT';
  } else if (texasPublicBeta && decision.mode === 'IN_PILOT') {
    // The statewide Texas beta is public regardless of waitlist, invite,
    // pause, disabled, or cap settings left in the environment.
    allowed = true;
    needsWaitlist = false;
    reason = 'IN_PILOT';
  } else if (mode === 'WAITLIST_ONLY' || !launchGateConfig.regionEnabled || launchGateConfig.admitsPaused) {
    allowed = false;
    needsWaitlist = true;
    reason = mode === 'WAITLIST_ONLY' ? 'WAITLIST_ONLY' : !launchGateConfig.regionEnabled ? 'REGION_DISABLED' : 'ADMITS_PAUSED';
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
      ...(existingPilotAdmission ? ['EXISTING_PILOT'] : []),
      ...(texasPublicBeta && decision.mode === 'IN_PILOT' ? ['TEXAS_PUBLIC_BETA'] : []),
      ...(parsed.data.inviteCode ? [inviteAccepted ? 'INVITE_ACCEPTED' : 'INVITE_REJECTED'] : [])
    ])
  );

  res.json({
    allowed,
    mode: existingPilotAdmission ? 'IN_PILOT' : decision.mode,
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
    city: parsed.data.city ?? null,
    state: parsed.data.state ?? null,
    ipGeo
  });

  const existingPilotAdmission = req.user?.launchMode === 'IN_PILOT';
  const responseAllowed = existingPilotAdmission || decision.allowed;
  const responseMode = existingPilotAdmission ? 'IN_PILOT' : decision.mode;
  const responseReasonCodes = existingPilotAdmission
    ? Array.from(new Set([...decision.reasonCodes, 'EXISTING_PILOT']))
    : decision.reasonCodes;

  if (req.user?.id) {
    try {
      // A prior IN_PILOT admission is durable. A follow-up geo-check without
      // fresh coordinates must not downgrade an authenticated member to
      // UNKNOWN and strand them on the next protected request.
      const persistedMode = existingPilotAdmission ? 'IN_PILOT' : decision.mode;
      await prisma.user.update({
        where: { id: req.user.id },
        data: {
          launchMode: persistedMode,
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
    allowed: responseAllowed,
    mode: responseMode,
    pilotRegionName: launchGateConfig.pilotRegionName,
    reasonCodes: responseReasonCodes,
    riskFlags: decision.riskFlags,
    recommendedNextStep: responseAllowed ? 'CONTINUE' : decision.recommendedNextStep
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

  const locationDecision = evaluateLaunchGate({
    lat: parsed.data.lat ?? null,
    lng: parsed.data.lng ?? null,
    accuracyMeters: parsed.data.accuracyMeters ?? null,
    zip: parsed.data.zip ?? null,
    city: parsed.data.city ?? null,
    state: parsed.data.state ?? null,
    ipGeo
  });
  const existingPilotAdmission = req.user?.launchMode === 'IN_PILOT';
  const statewide = isTexasPublicBeta();
  if (existingPilotAdmission || (statewide && locationDecision.allowed)) {
    // A Texas member should never be persisted as a waitlist lead because a
    // stale client or an older deployment routed them through this endpoint.
    const isTexasEligible = statewide;
    res.status(409).json({
      error: {
        code: isTexasEligible ? 'TEXAS_ALREADY_LIVE' : 'ALREADY_ADMITTED',
        message: isTexasEligible
          ? 'Texas access is open; continue to registration.'
          : 'Access is already open for this member.',
        details: {
          reason: isTexasEligible ? 'TEXAS_ELIGIBLE' : 'EXISTING_PILOT',
          eligible: true,
          allowed: true,
          mode: existingPilotAdmission ? 'IN_PILOT' : locationDecision.mode,
          needsWaitlist: false,
          continueUrl: '/launch-gate?callbackUrl=%2Fintake%2Faccount',
          pilotRegionName: locationDecision.pilotRegionName,
          reasonCodes: existingPilotAdmission
            ? Array.from(new Set([...locationDecision.reasonCodes, 'EXISTING_PILOT']))
            : locationDecision.reasonCodes,
          riskFlags: locationDecision.riskFlags,
          recommendedAction: 'ALLOW',
          recommendedNextStep: 'CONTINUE',
          coverage: statewide ? 'STATEWIDE' : 'RADIUS'
        }
      }
    });
    return;
  }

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
