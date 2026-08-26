import { Router, type RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";

import { prisma } from "../db/prisma";
import {
  TEXAS_LAUNCH_REGION_KEY,
  TEXAS_LAUNCH_REGION_NAME,
  normalizeLaunchRegionKey,
} from "../config/launchGate";
import { optionalAuthMiddleware } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errors";
import { validateBody, validateQuery } from "../middleware/validate";
import { evaluateLaunchGate } from "../services/launchGate";
import { lookupIpGeo } from "../services/ipGeo";
import { getRequestIp } from "../services/requestIp";
import {
  buildLaunchGateConfigForRegion,
  getRegionLaunchConfig,
  isInviteRequired,
  isWaitlistOnly,
  listRegionLaunchConfigs,
  projectEffectiveRegionLaunchConfig,
} from "../services/launchConfig";
import { consumeInviteToken, validateInviteToken } from "../services/inviteService";
import { evaluateAdmissionControls } from "../services/launchControls";
import { buildRiskFlagRecords, requiresStepUp } from "../services/launchRisk";
import { maybeHandleAcceptedUser } from "../services/referralProgram";
import { haversineMiles, type LaunchGateDecision, type LaunchGateInput } from "../services/launchGate";

export const router = Router();
const RECENT_LAUNCH_STATE_TTL_MS = 24 * 60 * 60 * 1000;
const truthyValues = new Set(["1", "true", "yes", "on"]);
const WAITLIST_INTENTS = ["serious_partnership", "intentional_dating", "not_sure_yet"] as const;

router.use(optionalAuthMiddleware());

const devLaunchGateBypassEnabled = (): boolean => {
  if ((process.env.NODE_ENV ?? "development").toLowerCase() === "production") {
    return false;
  }
  return truthyValues.has(String(process.env.DEV_LAUNCH_GATE_BYPASS ?? "").trim().toLowerCase());
};

const buildDevLaunchGateResponse = () => ({
  allowed: true,
  mode: "IN_PILOT" as const,
  pilotRegionName: TEXAS_LAUNCH_REGION_NAME,
  pilotRegionKey: TEXAS_LAUNCH_REGION_KEY,
  reasonCodes: ["DEV_LAUNCH_GATE_BYPASS"],
  riskFlags: [] as string[],
  vpnLikely: false,
  riskScore: 0,
  recommendedAction: "ALLOW" as const,
  recommendedNextStep: "CONTINUE" as const,
  coverage: "STATEWIDE" as const,
});

const coverageForRegion = (regionKey: string): "STATEWIDE" | "RADIUS" =>
  normalizeLaunchRegionKey(regionKey) === TEXAS_LAUNCH_REGION_KEY ? "STATEWIDE" : "RADIUS";

const geoCheckSchema = z
  .object({
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    accuracyMeters: z.number().finite().nullable().optional(),
    zip: z.string().trim().nullable().optional(),
    city: z.string().trim().nullable().optional(),
    state: z.string().trim().nullable().optional(),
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
    source: z.enum(["landing", "app", "unknown"]).optional(),
    intent: z.enum(WAITLIST_INTENTS),
    emailConsent: z.boolean(),
  })
  .strict();

const statusQuerySchema = z
  .object({
    region: z.string().trim().optional(),
  })
  .strict();

const parseRegionKeyFromQuery = (query: unknown): string | null => {
  if (!query || typeof query !== "object") return null;
  const record = query as Record<string, unknown>;
  const value = typeof record.region === "string" ? record.region.trim() : "";
  return value.length ? value : null;
};

type RegionLaunchDecision = {
  region: Awaited<ReturnType<typeof getRegionLaunchConfig>>;
  decision: LaunchGateDecision;
  distanceMiles: number | null;
};

const computeDistanceMiles = (lat: number | null | undefined, lng: number | null | undefined, region: {
  centerLat: number;
  centerLng: number;
}): number | null => {
  if (typeof lat !== "number" || !Number.isFinite(lat) || typeof lng !== "number" || !Number.isFinite(lng)) {
    return null;
  }
  return haversineMiles(lat, lng, region.centerLat, region.centerLng);
};

const compareRegionDecisions = (a: RegionLaunchDecision, b: RegionLaunchDecision): number => {
  const aInPilot = a.decision.mode === "IN_PILOT" ? 1 : 0;
  const bInPilot = b.decision.mode === "IN_PILOT" ? 1 : 0;
  if (aInPilot !== bInPilot) {
    return bInPilot - aInPilot;
  }
  if (a.distanceMiles != null && b.distanceMiles != null) {
    if (a.distanceMiles !== b.distanceMiles) {
      return a.distanceMiles - b.distanceMiles;
    }
  } else if (a.distanceMiles != null) {
    return -1;
  } else if (b.distanceMiles != null) {
    return 1;
  }
  return a.region.regionKey.localeCompare(b.region.regionKey);
};

const resolveLaunchRegionDecision = async (
  input: LaunchGateInput & { ipGeo?: ReturnType<typeof lookupIpGeo> | null },
  regionKey?: string | null,
): Promise<{ selected: RegionLaunchDecision; evaluated: RegionLaunchDecision[] }> => {
  const regions = regionKey ? [await getRegionLaunchConfig(regionKey)] : await listRegionLaunchConfigs();
  const evaluated = regions.map((region) => {
    const effectiveRegion = projectEffectiveRegionLaunchConfig(region);
    const decision = evaluateLaunchGate(input, buildLaunchGateConfigForRegion(effectiveRegion));
    return {
      region: effectiveRegion,
      decision,
      distanceMiles: computeDistanceMiles(input.lat ?? null, input.lng ?? null, effectiveRegion),
    };
  });
  evaluated.sort(compareRegionDecisions);
  return {
    selected: evaluated[0],
    evaluated,
  };
};

const statusPostSchema = z
  .object({
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    accuracyMeters: z.number().finite().nullable().optional(),
    zip: z.string().trim().nullable().optional(),
    city: z.string().trim().nullable().optional(),
    state: z.string().trim().nullable().optional(),
    inviteCode: z.string().trim().min(6).nullable().optional(),
  })
  .strict();

const inviteAttemptLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    const body = req.body as { inviteCode?: string | null } | undefined;
    if (!body || typeof body.inviteCode !== "string") return true;
    return body.inviteCode.trim().length === 0;
  },
}) as unknown as RequestHandler;

const waitlistLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
}) as unknown as RequestHandler;

const normalizeEmail = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length ? trimmed : null;
};

const normalizePhone = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const normalized = value.trim().replace(/[^0-9+]/g, "");
  return normalized.length && /\d/.test(normalized) ? normalized : null;
};

const buildWaitlistEmailKey = (email: string | null): string | null =>
  email ? `email:${email}` : null;

const buildWaitlistPhoneKey = (phone: string | null): string | null =>
  phone ? `phone:${phone}` : null;

const isUniqueConstraintError = (error: unknown): boolean =>
  Boolean(error && typeof error === "object" && "code" in error && error.code === "P2002");

const duplicateWaitlistError = () =>
  new AppError(409, "DUPLICATE_WAITLIST_ENTRY", "Already on the waitlist");

const normalizeInviteCode = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const truncateCoord = (value: number | null | undefined): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Number.parseFloat(value.toFixed(3));
};

const normalizeZipFromValuesMap = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.length) return null;
  const match = trimmed.match(/^\d{5}/);
  return match ? match[0] : null;
};

const parseLocationCity = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.length) return null;
  const byComma = trimmed.split(",");
  const city = byComma[0]?.trim();
  if (city && city.length) {
    return city;
  }
  return trimmed;
};

const parseLocationState = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.length) return null;
  const parts = trimmed.split(",");
  const state = (parts.length >= 2 ? parts[parts.length - 1] : parts[0]).trim();
  return state.length ? state : null;
};

const normalizeTextInput = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const normalizeNumericFromValuesMap = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = typeof value === "string" ? Number.parseFloat(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
};

const readStoredLaunchLocation = async (userId: string | null | undefined): Promise<{
  zip: string | null;
  lat: number | null;
  lng: number | null;
  city: string | null;
  state: string | null;
}> => {
  if (!userId) {
    return { zip: null, lat: null, lng: null, city: null, state: null };
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { valuesMap: { select: { map: true } } },
    });

    const valuesMap = (user?.valuesMap?.map ?? null) as Record<string, unknown> | null;
    if (!valuesMap) {
      return { zip: null, lat: null, lng: null, city: null, state: null };
    }

    const zip =
      normalizeZipFromValuesMap(typeof valuesMap.postal_code === "string" ? valuesMap.postal_code : undefined) ||
      normalizeZipFromValuesMap(typeof valuesMap.postalCode === "string" ? valuesMap.postalCode : undefined) ||
      normalizeZipFromValuesMap(typeof valuesMap.zip === "string" ? valuesMap.zip : undefined) ||
      normalizeZipFromValuesMap(typeof valuesMap.zip_code === "string" ? valuesMap.zip_code : undefined) ||
      normalizeZipFromValuesMap(typeof valuesMap.zipCode === "string" ? valuesMap.zipCode : undefined) ||
      normalizeZipFromValuesMap(typeof valuesMap.postalCode === "string" ? valuesMap.postalCode : undefined);
    const city = parseLocationCity(
      valuesMap.city ??
        valuesMap.cityName ??
        valuesMap.city_name ??
        valuesMap.locationCity ??
        valuesMap.town ??
        valuesMap.location_city,
    );
    const state =
      parseLocationState(valuesMap.state) ||
      parseLocationState(valuesMap.stateCode) ||
      parseLocationState(valuesMap.state_name) ||
      parseLocationState(valuesMap.stateCodeRaw) ||
      parseLocationState(valuesMap.state_code);

    const coordinatesRaw = valuesMap.coordinates;
    if (Array.isArray(coordinatesRaw) && coordinatesRaw.length >= 2) {
      const storedLat = normalizeNumericFromValuesMap(coordinatesRaw[0]);
      const storedLng = normalizeNumericFromValuesMap(coordinatesRaw[1]);
      if (storedLat !== null && storedLng !== null) {
        return {
          zip,
          lat: storedLat,
          lng: storedLng,
          city,
          state,
        };
      }
    }

    const locationRaw = valuesMap.location as Record<string, unknown> | undefined | null;
    const locationObj = locationRaw && typeof locationRaw === "object" ? locationRaw : null;
    const storedLat = locationObj ? normalizeNumericFromValuesMap(locationObj.lat) : null;
    const storedLng = locationObj ? normalizeNumericFromValuesMap(locationObj.lng) : null;
    const locationCity = locationObj ? parseLocationCity(locationObj.city) : null;
    const locationState = locationObj ? parseLocationState(locationObj.state) : null;

    if (storedLat !== null && storedLng !== null) {
      return {
        zip,
        lat: storedLat,
        lng: storedLng,
        city: city ?? locationCity,
        state: state ?? locationState,
      };
    }

    return { zip, lat: null, lng: null, city, state };
  } catch (error) {
    console.warn("[launch] failed to read stored launch location", {
      userId,
      error: (error as Error)?.message ?? String(error),
    });
    return { zip: null, lat: null, lng: null, city: null, state: null };
  }
};

router.post("/geo-check", validateBody(geoCheckSchema), asyncHandler(async (req, res) => {
  const parsed = req.body as z.infer<typeof geoCheckSchema>;

  if (devLaunchGateBypassEnabled()) {
    res.json({
      ok: true,
      ...buildDevLaunchGateResponse(),
    });
    return;
  }

  const storedLocation = await readStoredLaunchLocation(req.user?.id);

  const regionKey = parseRegionKeyFromQuery(req.query);
  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);
  const resolvedLat = parsed.lat ?? storedLocation.lat;
  const resolvedLng = parsed.lng ?? storedLocation.lng;
  const resolvedZip = parsed.zip ?? storedLocation.zip;
  const resolvedCity = normalizeTextInput(parsed.city ?? storedLocation.city);
  const resolvedState = normalizeTextInput(parsed.state ?? storedLocation.state);

  const { selected } = await resolveLaunchRegionDecision(
    {
      // Evaluate the browser's full-precision fix. Truncating to three decimal
      // places here can move a legitimate boundary coordinate outside the
      // official Texas outline; truncation remains limited to persistence-only
      // telemetry in the waitlist path below.
      lat: resolvedLat,
      lng: resolvedLng,
      accuracyMeters: parsed.accuracyMeters ?? null,
      zip: resolvedZip,
      city: resolvedCity,
      state: resolvedState,
      ipGeo,
    },
    regionKey,
  );
  const region = selected.region;
  const decision = selected.decision;
  const checkedAt = new Date();
  const riskFlagRecords = buildRiskFlagRecords(decision.riskFlags, checkedAt);

  if (req.user?.id) {
    try {
      const priorState = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: { launchMode: true },
      });
      const existingPilotAdmission = priorState?.launchMode === "IN_PILOT";
      await prisma.user.update({
        where: { id: req.user.id },
        data: {
          // A fresh geo check must not revoke a previously admitted member.
          // Admission controls apply to new registrations; returning-member
          // access remains durable even when the new location is unavailable.
          launchMode: existingPilotAdmission ? "IN_PILOT" : decision.mode,
          launchRegionKey: region.regionKey,
          launchCheckedAt: checkedAt,
          launchRiskFlags: riskFlagRecords,
        },
      });
      await maybeHandleAcceptedUser(req.user.id, region.regionKey);
    } catch (error) {
      console.warn("[launch] failed to persist user launch state", error);
    }
  }

  const requestId = (req as any).requestId ?? null;
  const stepUpRequired = decision.allowed && requiresStepUp(decision.riskFlags, decision.riskScore);

  console.info("[launch] geo-check", {
    requestId,
    userId: req.user?.id ?? null,
    ipCountry: ipGeo?.country ?? null,
    gpsInPilot: decision.reasonCodes.includes("GPS_IN_PILOT"),
    ipInUS: ipGeo?.country ? ipGeo.country.toUpperCase() === "US" : null,
    riskFlags: decision.riskFlags,
    riskScore: decision.riskScore,
    vpnLikely: decision.vpnLikely,
    recommendedAction: decision.recommendedAction,
    stepUpRequired,
    reasonCodes: decision.reasonCodes,
  });
  if (stepUpRequired) {
    console.info("[launch] step-up required", {
      requestId,
      userId: req.user?.id ?? null,
      riskFlags: decision.riskFlags,
      riskScore: decision.riskScore,
      vpnLikely: decision.vpnLikely,
    });
  }

  res.json({
    ok: true,
    allowed: decision.allowed,
    mode: decision.mode,
    pilotRegionName: region.name,
    pilotRegionKey: region.regionKey,
    reasonCodes: decision.reasonCodes,
    riskFlags: decision.riskFlags,
    vpnLikely: decision.vpnLikely,
    riskScore: decision.riskScore,
    recommendedAction: decision.recommendedAction,
    recommendedNextStep: decision.recommendedNextStep,
    coverage: coverageForRegion(region.regionKey),
  });
}));

router.get("/status", validateQuery(statusQuerySchema), asyncHandler(async (req, res) => {
  const regionKey = parseRegionKeyFromQuery(req.query);
  const region = projectEffectiveRegionLaunchConfig(await getRegionLaunchConfig(regionKey ?? undefined));
  res.json({
    regionKey: region.regionKey,
    name: region.name,
    mode: region.mode,
    regionEnabled: region.regionEnabled,
    admitsPaused: region.admitsPaused,
    invitesPaused: region.invitesPaused,
    newMemberDailyCap: region.newMemberDailyCap,
    activeMemberCap: region.activeMemberCap,
    fallbackMessage: region.fallbackMessage ?? null,
    inviteRequired: isInviteRequired(region.mode),
    radiusMiles: region.radiusMiles,
    coverage: coverageForRegion(region.regionKey),
  });
}));

router.post(
  "/status",
  inviteAttemptLimiter,
  validateQuery(statusQuerySchema),
  validateBody(statusPostSchema),
  asyncHandler(async (req, res) => {
    const parsed = req.body as z.infer<typeof statusPostSchema>;

    if (devLaunchGateBypassEnabled()) {
      res.json({
        ...buildDevLaunchGateResponse(),
        reason: "DEV_LAUNCH_GATE_BYPASS",
        needsWaitlist: false,
        inviteAccepted: Boolean(normalizeInviteCode(parsed.inviteCode ?? null)),
        fallbackMessage: null,
      });
      return;
    }

    const storedLocation = await readStoredLaunchLocation(req.user?.id);
    const regionKey = parseRegionKeyFromQuery(req.query);
    const ip = getRequestIp(req);
    const ipGeo = lookupIpGeo(ip);
    const hasGeoInput = Boolean(
      (typeof parsed.lat === "number" && Number.isFinite(parsed.lat)) ||
        (typeof parsed.lng === "number" && Number.isFinite(parsed.lng)) ||
        (parsed.zip && parsed.zip.trim().length > 0) ||
        (parsed.city && parsed.city.trim().length > 0) ||
        (parsed.state && parsed.state.trim().length > 0),
    );
    const hasStoredLocation =
      !hasGeoInput &&
      (storedLocation.lat !== null ||
        storedLocation.lng !== null ||
        storedLocation.zip !== null ||
        storedLocation.city !== null ||
        storedLocation.state !== null);

    let hasExistingPilotAdmission = false;
    let hasRecentVerifiedPilot = false;
    if (req.user?.id) {
      try {
        const priorState = await prisma.user.findUnique({
          where: { id: req.user.id },
          select: {
            launchMode: true,
            launchCheckedAt: true,
          },
        });
        if (priorState?.launchMode === "IN_PILOT") {
          hasExistingPilotAdmission = true;
          // An existing admission is durable. The 24-hour timestamp is useful
          // for telemetry only; pause/cap controls apply to new admissions.
          hasRecentVerifiedPilot = Boolean(
            priorState.launchCheckedAt &&
              Date.now() - priorState.launchCheckedAt.getTime() <= RECENT_LAUNCH_STATE_TTL_MS,
          );
        }
      } catch (error) {
        console.warn("[launch] failed to load prior launch status", {
          userId: req.user.id,
          error: (error as Error)?.message ?? String(error),
        });
      }
    }

    const { selected } = await resolveLaunchRegionDecision(
      {
        // Use raw request coordinates for admission. Persisted launch-state
        // telemetry may be rounded separately, but admission must evaluate the
        // exact GPS fix the browser supplied.
        lat: hasGeoInput ? parsed.lat ?? null : storedLocation.lat ?? parsed.lat ?? null,
        lng: hasGeoInput ? parsed.lng ?? null : storedLocation.lng ?? parsed.lng ?? null,
        accuracyMeters: parsed.accuracyMeters ?? null,
        zip: hasGeoInput ? parsed.zip ?? null : storedLocation.zip ?? parsed.zip ?? null,
        city: hasGeoInput ? parsed.city ?? null : storedLocation.city ?? parsed.city ?? null,
        state: hasGeoInput ? parsed.state ?? null : storedLocation.state ?? parsed.state ?? null,
        ipGeo,
      },
      regionKey,
    );
    const region = selected.region;
    const decision = selected.decision;
    const decisionMode = hasExistingPilotAdmission ? "IN_PILOT" : decision.mode;

    const inviteCode = normalizeInviteCode(parsed.inviteCode ?? null);
    let inviteAccepted = false;
    let inviteReason: string | null = null;
    let inviteId: string | null = null;
    let launchControlReason: string | null = null;
    let fallbackMessage: string | null = null;

    let hasConsumedInvite = false;
    if (req.user?.id) {
      const userInvite = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: { inviteConsumedAt: true, inviteId: true },
      });
      hasConsumedInvite = Boolean(userInvite?.inviteConsumedAt && userInvite?.inviteId);
      if (hasConsumedInvite) {
        inviteAccepted = true;
        inviteId = userInvite?.inviteId ?? null;
      }
    }
    const existingAdmission = hasExistingPilotAdmission || hasConsumedInvite;

    if (inviteCode && !hasConsumedInvite) {
      const inviteControls = await evaluateAdmissionControls({
        region,
        path: "invite",
      });
      if (inviteControls.blocked) {
        inviteReason = inviteControls.reason ?? "invites_paused";
        launchControlReason = inviteControls.reason ?? "INVITES_PAUSED";
        fallbackMessage = inviteControls.fallbackMessage;
      } else {
        const validation = await validateInviteToken(inviteCode);
        if (validation.valid) {
          inviteId = validation.inviteId ?? null;
          if (req.user?.id) {
            const consumed = await consumeInviteToken(inviteCode, req.user.id);
            if (consumed.valid) {
              inviteAccepted = true;
              inviteId = consumed.inviteId ?? inviteId;
              await prisma.user.update({
                where: { id: req.user.id },
                data: {
                  launchRegionKey: region.regionKey,
                },
              });
            } else {
              inviteReason = consumed.reason ?? "invalid";
            }
          } else {
            inviteAccepted = true;
          }
        } else {
          inviteReason = validation.reason ?? "invalid";
        }
      }
    }

    const waitlistOnly = isWaitlistOnly(region.mode);
    const inviteRequired = isInviteRequired(region.mode);
    let allowed = false;
    let needsWaitlist = false;
    let reason = "UNKNOWN";

    if (waitlistOnly && !existingAdmission) {
      allowed = false;
      needsWaitlist = true;
      reason = "WAITLIST_ONLY";
    } else if (decisionMode === "IN_PILOT") {
      if (existingAdmission) {
        allowed = true;
        reason = hasExistingPilotAdmission
          ? hasRecentVerifiedPilot
            ? "RECENT_VERIFIED_PILOT"
            : "EXISTING_PILOT"
          : "IN_PILOT";
      } else if (inviteRequired && !inviteAccepted) {
        if (launchControlReason) {
          allowed = false;
          needsWaitlist = true;
          reason = launchControlReason;
        } else {
          allowed = false;
          needsWaitlist = false;
          reason = "INVITE_REQUIRED";
        }
      } else if (!existingAdmission && !inviteRequired) {
        const admitControls = await evaluateAdmissionControls({
          region,
          path: "admit",
        });
        if (admitControls.blocked) {
          allowed = false;
          needsWaitlist = true;
          reason = admitControls.reason ?? "ADMITS_PAUSED";
          fallbackMessage = admitControls.fallbackMessage;
        } else {
          allowed = true;
          reason = "IN_PILOT";
        }
      } else {
        allowed = true;
        reason = "IN_PILOT";
      }
    } else if (decisionMode === "OUT_OF_PILOT") {
      if (inviteAccepted) {
        allowed = true;
        reason = "INVITE_ACCEPTED";
      } else if (launchControlReason) {
        allowed = false;
        needsWaitlist = true;
        reason = launchControlReason;
      } else {
        allowed = false;
        needsWaitlist = true;
        reason = "OUT_OF_PILOT";
      }
    } else {
      allowed = false;
      needsWaitlist = false;
      reason = "GEO_REQUIRED";
    }

    const recommendedNextStep = allowed ? "CONTINUE" : needsWaitlist ? "JOIN_WAITLIST" : "REQUEST_GEO";
    const reasonCodes = Array.from(
      new Set([
        ...decision.reasonCodes,
        ...(hasExistingPilotAdmission ? ["EXISTING_PILOT"] : []),
        ...(hasRecentVerifiedPilot ? ["RECENT_VERIFIED_PILOT"] : []),
        ...(inviteCode ? [inviteAccepted ? "INVITE_ACCEPTED" : "INVITE_REJECTED"] : []),
        ...(launchControlReason ? [launchControlReason] : []),
      ]),
    );

    const requestId = (req as any).requestId ?? null;

    console.info("[launch] status", {
      requestId,
      userId: req.user?.id ?? null,
      regionKey: region.regionKey,
      mode: decisionMode,
      allowed,
      reason,
      needsWaitlist,
      inviteProvided: Boolean(inviteCode),
      inviteAccepted,
      inviteId,
      inviteReason,
      riskFlags: decision.riskFlags,
    });

    if (req.user?.id && (hasGeoInput || hasStoredLocation)) {
      try {
        await prisma.user.update({
          where: { id: req.user.id },
          data: {
            launchMode: hasExistingPilotAdmission ? "IN_PILOT" : decision.mode,
            launchRegionKey: region.regionKey,
            launchCheckedAt: new Date(),
            launchRiskFlags: decision.riskFlags,
          },
        });
        await maybeHandleAcceptedUser(req.user.id, region.regionKey);
      } catch (error) {
        console.warn("[launch] failed to persist user launch state", error);
      }
    }

    res.json({
      allowed,
      mode: decisionMode,
      reason,
      needsWaitlist,
      inviteAccepted,
      riskFlags: decision.riskFlags,
      reasonCodes,
      recommendedNextStep,
      pilotRegionName: region.name,
      fallbackMessage,
      coverage: coverageForRegion(region.regionKey),
    });
  }),
);

router.post("/waitlist", waitlistLimiter, validateBody(waitlistSchema), asyncHandler(async (req, res) => {
  const parsed = req.body as z.infer<typeof waitlistSchema>;

  const email = normalizeEmail(parsed.email ?? null);
  const phone = normalizePhone(parsed.phone ?? null);
  if (!email && !phone) {
    throw new AppError(400, "VALIDATION_ERROR", "Email or phone required", {
      fields: {
        email: ["Add an email or phone number to join the waitlist."],
        phone: ["Add an email or phone number to join the waitlist."],
      },
    });
  }
  if (email && !parsed.emailConsent) {
    throw new AppError(400, "VALIDATION_ERROR", "Email consent required", {
      fields: {
        emailConsent: ["Consent is required before Verami can contact this email."],
      },
    });
  }

  const emailKey = buildWaitlistEmailKey(email);
  const phoneKey = buildWaitlistPhoneKey(phone);
  const duplicateFilters = [
    ...(emailKey ? [{ emailKey }] : []),
    ...(phoneKey ? [{ phoneKey }] : []),
  ];

  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);
  const latTrunc = truncateCoord(parsed.lat ?? null);
  const lngTrunc = truncateCoord(parsed.lng ?? null);
  const waitlistDecision = evaluateLaunchGate({
    lat: parsed.lat ?? null,
    lng: parsed.lng ?? null,
    accuracyMeters: parsed.accuracyMeters ?? null,
    zip: parsed.zip ?? null,
    city: parsed.city ?? null,
    state: parsed.state ?? null,
    ipGeo,
  });

  // The waitlist form is also reachable through stale links and older clients.
  // A definitive Texas signal must never create a waitlist row simply because
  // the user reached that page; hand the client back to the registration flow.
  if (waitlistDecision.allowed) {
    throw new AppError(409, "TEXAS_ALREADY_LIVE", "Texas access is open; continue to registration.", {
      reason: "TEXAS_ELIGIBLE",
      eligible: true,
      allowed: true,
      mode: waitlistDecision.mode,
      needsWaitlist: false,
      continueUrl: "/launch-gate?callbackUrl=%2Fintake%2Faccount",
      pilotRegionName: waitlistDecision.pilotRegionName,
      reasonCodes: waitlistDecision.reasonCodes,
      riskFlags: waitlistDecision.riskFlags,
      recommendedAction: waitlistDecision.recommendedAction,
      recommendedNextStep: "CONTINUE",
      coverage: "STATEWIDE",
    });
  }

  try {
    const existing = await prisma.waitlistEntry.findFirst({
      where: { OR: duplicateFilters },
      select: { id: true },
    });
    if (existing) {
      throw duplicateWaitlistError();
    }

    await prisma.waitlistEntry.create({
      data: {
        email,
        emailKey,
        phone,
        phoneKey,
        intent: parsed.intent,
        emailConsentAt: email && parsed.emailConsent ? new Date() : null,
        source: parsed.source ?? "unknown",
        ip: ipGeo?.ip ?? ip ?? null,
        userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
        ipCountry: ipGeo?.country ?? null,
        ipRegion: ipGeo?.region ?? null,
        ipCity: ipGeo?.city ?? null,
        latTrunc,
        lngTrunc,
        zip: parsed.zip ?? null,
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (isUniqueConstraintError(error)) {
      throw duplicateWaitlistError();
    }
    throw new AppError(503, "WAITLIST_UNAVAILABLE", "Waitlist is temporarily unavailable", {
      retryable: true,
    });
  }

  res.json({ ok: true });
}));
