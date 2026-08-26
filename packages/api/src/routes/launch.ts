import { Router } from "express";
import { z } from "zod";

import { launchGateConfig, isInviteRequired } from "../config/launchGate";
import { evaluateLaunchGate, isTexasStatewideLaunch } from "../services/launchGate";
import { lookupIpGeo } from "../services/ipGeo";
import { getRequestIp } from "../services/requestIp";
import { prisma } from "../lib/prisma";
import { createLogger } from "../lib/logger";

const router = Router();
const log = createLogger("launch-gate");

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
    source: z.enum(["landing", "app", "unknown"]).optional()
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
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Number.parseFloat(value.toFixed(3));
};

router.get("/v1/launch/status", async (_req, res) => {
  res.json({
    regionKey: launchGateConfig.pilotRegionKey,
    name: launchGateConfig.pilotRegionName,
    mode: launchGateConfig.defaultLaunchMode,
    // Keep the status contract explicit so clients and operators cannot infer
    // a closed Texas launch from stale legacy controls.
    regionEnabled: launchGateConfig.regionEnabled,
    enabled: launchGateConfig.regionEnabled,
    admitsPaused: launchGateConfig.admitsPaused,
    invitesPaused: launchGateConfig.invitesPaused,
    newMemberDailyCap: launchGateConfig.newMemberDailyCap,
    activeMemberCap: launchGateConfig.activeMemberCap,
    fallbackMessage: launchGateConfig.fallbackMessage,
    inviteRequired: isInviteRequired(launchGateConfig.defaultLaunchMode),
    radiusMiles: launchGateConfig.pilotRadiusMiles,
    statewide: launchGateConfig.pilotRegionKey === "texas",
    stateCodes: launchGateConfig.pilotStateCodes,
    coverage: launchGateConfig.pilotRegionKey === "texas" ? "STATEWIDE" : "RADIUS"
  });
});

router.post("/v1/launch/geo-check", async (req, res) => {
  const parsed = geoCheckSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: "invalid_payload" });
    return;
  }

  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);
  const decision = evaluateLaunchGate(
    {
      lat: parsed.data.lat ?? null,
      lng: parsed.data.lng ?? null,
      accuracyMeters: parsed.data.accuracyMeters ?? null,
      zip: parsed.data.zip ?? null,
      city: parsed.data.city ?? null,
      state: parsed.data.state ?? null,
      ipGeo
    },
    launchGateConfig
  );

  log.info(
    {
      requestId: req.requestId ?? null,
      ipCountry: ipGeo?.country ?? null,
      gpsInPilot: decision.reasonCodes.includes("GPS_IN_PILOT"),
      ipInUS: ipGeo?.country ? ipGeo.country.toUpperCase() === "US" : null,
      riskFlags: decision.riskFlags,
      riskScore: decision.riskScore,
      vpnLikely: decision.vpnLikely,
      recommendedAction: decision.recommendedAction,
      reasonCodes: decision.reasonCodes
    },
    "launch.geo_check"
  );

  res.json({
    ok: true,
    allowed: decision.allowed,
    mode: decision.mode,
    pilotRegionName: decision.pilotRegionName,
    reasonCodes: decision.reasonCodes,
    riskFlags: decision.riskFlags,
    vpnLikely: decision.vpnLikely,
    riskScore: decision.riskScore,
    recommendedAction: decision.recommendedAction,
    recommendedNextStep: decision.recommendedNextStep
  });
});

router.post("/v1/launch/waitlist", async (req, res) => {
  const parsed = waitlistSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: "invalid_payload" });
    return;
  }

  const email = normalizeEmail(parsed.data.email ?? null);
  const phone = normalizePhone(parsed.data.phone ?? null);
  if (!email && !phone) {
    res.status(400).json({ ok: false, error: "missing_contact" });
    return;
  }

  const latTrunc = truncateCoord(parsed.data.lat ?? null);
  const lngTrunc = truncateCoord(parsed.data.lng ?? null);
  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);
  const locationDecision = evaluateLaunchGate(
    {
      lat: parsed.data.lat ?? null,
      lng: parsed.data.lng ?? null,
      accuracyMeters: parsed.data.accuracyMeters ?? null,
      zip: parsed.data.zip ?? null,
      city: parsed.data.city ?? null,
      state: parsed.data.state ?? null,
      ipGeo
    },
    launchGateConfig
  );
  if (isTexasStatewideLaunch(launchGateConfig) && locationDecision.allowed) {
    // A Texas member should never be persisted as a waitlist lead because a
    // stale client or an older deployment routed them through this endpoint.
    res.status(409).json({
      error: {
        code: "TEXAS_ALREADY_LIVE",
        message: "Texas access is open; continue to registration.",
        details: {
          reason: "TEXAS_ELIGIBLE",
          eligible: true,
          allowed: true,
          mode: locationDecision.mode,
          needsWaitlist: false,
          continueUrl: "/launch-gate?callbackUrl=%2Fintake%2Faccount",
          pilotRegionName: locationDecision.pilotRegionName,
          reasonCodes: locationDecision.reasonCodes,
          riskFlags: locationDecision.riskFlags,
           recommendedAction: locationDecision.recommendedAction,
          recommendedNextStep: "CONTINUE",
          coverage: "STATEWIDE"
        }
      }
    });
    return;
  }

  try {
    const waitlistDelegate = (prisma as unknown as { waitlistEntry?: { create: (args: any) => Promise<unknown> } })
      .waitlistEntry;
    if (waitlistDelegate?.create) {
      await waitlistDelegate.create({
        data: {
          email,
          phone,
          source: parsed.data.source ?? "unknown",
          ip: null,
          userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
          ipCountry: null,
          ipRegion: null,
          ipCity: null,
          latTrunc,
          lngTrunc,
          zip: parsed.data.zip ?? null
        }
      });
    }
  } catch (error) {
    log.warn(
      {
        requestId: req.requestId ?? null,
        error: error instanceof Error ? error.message : String(error)
      },
      "launch.waitlist_write_failed"
    );
  }

  res.json({ ok: true });
});

export default router;
