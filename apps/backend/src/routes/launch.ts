import { Router, type RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";

import { prisma } from "../db/prisma";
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
} from "../services/launchConfig";
import { consumeInviteToken, validateInviteToken } from "../services/inviteService";
import { buildRiskFlagRecords, requiresStepUp } from "../services/launchRisk";
import { maybeHandleAcceptedUser } from "../services/referralProgram";

export const router = Router();
const RECENT_LAUNCH_STATE_TTL_MS = 24 * 60 * 60 * 1000;

router.use(optionalAuthMiddleware());

const geoCheckSchema = z
  .object({
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    accuracyMeters: z.number().finite().nullable().optional(),
    zip: z.string().trim().nullable().optional(),
  })
  .strict();

const waitlistSchema = z
  .object({
    email: z.string().trim().email().nullable().optional(),
    phone: z.string().trim().min(5).nullable().optional(),
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    zip: z.string().trim().nullable().optional(),
    source: z.enum(["landing", "app", "unknown"]).optional(),
  })
  .strict();

const statusQuerySchema = z
  .object({
    region: z.string().trim().optional(),
  })
  .strict();

const statusPostSchema = z
  .object({
    lat: z.number().finite().nullable().optional(),
    lng: z.number().finite().nullable().optional(),
    accuracyMeters: z.number().finite().nullable().optional(),
    zip: z.string().trim().nullable().optional(),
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

const normalizeInviteCode = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const truncateCoord = (value: number | null | undefined): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Number.parseFloat(value.toFixed(3));
};

router.post("/geo-check", validateBody(geoCheckSchema), asyncHandler(async (req, res) => {
  const parsed = req.body as z.infer<typeof geoCheckSchema>;

  const region = await getRegionLaunchConfig();
  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);

  const decision = evaluateLaunchGate(
    {
      lat: parsed.lat ?? null,
      lng: parsed.lng ?? null,
      accuracyMeters: parsed.accuracyMeters ?? null,
      zip: parsed.zip ?? null,
      ipGeo,
    },
    buildLaunchGateConfigForRegion(region),
  );
  const checkedAt = new Date();
  const riskFlagRecords = buildRiskFlagRecords(decision.riskFlags, checkedAt);

  if (req.user?.id) {
    try {
      await prisma.user.update({
        where: { id: req.user.id },
        data: {
          launchMode: decision.mode,
          launchCheckedAt: checkedAt,
          launchRiskFlags: riskFlagRecords,
        },
      });
      await maybeHandleAcceptedUser(req.user.id);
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
    reasonCodes: decision.reasonCodes,
    riskFlags: decision.riskFlags,
    vpnLikely: decision.vpnLikely,
    riskScore: decision.riskScore,
    recommendedAction: decision.recommendedAction,
    recommendedNextStep: decision.recommendedNextStep,
  });
}));

router.get("/status", validateQuery(statusQuerySchema), asyncHandler(async (req, res) => {
  const regionKey = (req.query as { region?: string }).region ?? null;
  const region = await getRegionLaunchConfig(regionKey ?? undefined);
  res.json({
    regionKey: region.regionKey,
    name: region.name,
    mode: region.mode,
    inviteRequired: isInviteRequired(region.mode),
    radiusMiles: region.radiusMiles,
  });
}));

router.post(
  "/status",
  inviteAttemptLimiter,
  validateQuery(statusQuerySchema),
  validateBody(statusPostSchema),
  asyncHandler(async (req, res) => {
    const parsed = req.body as z.infer<typeof statusPostSchema>;
    const regionKey = (req.query as { region?: string }).region ?? null;
    const region = await getRegionLaunchConfig(regionKey ?? undefined);
    const ip = getRequestIp(req);
    const ipGeo = lookupIpGeo(ip);
    const hasGeoInput = Boolean(
      (typeof parsed.lat === "number" && Number.isFinite(parsed.lat)) ||
        (typeof parsed.lng === "number" && Number.isFinite(parsed.lng)) ||
        (parsed.zip && parsed.zip.trim().length > 0),
    );

    let hasRecentVerifiedPilot = false;
    if (req.user?.id && !hasGeoInput) {
      try {
        const priorState = await prisma.user.findUnique({
          where: { id: req.user.id },
          select: {
            launchMode: true,
            launchCheckedAt: true,
          },
        });
        if (
          priorState?.launchMode === "IN_PILOT" &&
          priorState.launchCheckedAt &&
          Date.now() - priorState.launchCheckedAt.getTime() <= RECENT_LAUNCH_STATE_TTL_MS
        ) {
          hasRecentVerifiedPilot = true;
        }
      } catch (error) {
        console.warn("[launch] failed to load prior launch status", {
          userId: req.user.id,
          error: (error as Error)?.message ?? String(error),
        });
      }
    }

    const decision = evaluateLaunchGate(
      {
        lat: parsed.lat ?? null,
        lng: parsed.lng ?? null,
        accuracyMeters: parsed.accuracyMeters ?? null,
        zip: parsed.zip ?? null,
        ipGeo,
      },
      buildLaunchGateConfigForRegion(region),
    );
    const decisionMode = hasRecentVerifiedPilot ? "IN_PILOT" : decision.mode;

    const inviteCode = normalizeInviteCode(parsed.inviteCode ?? null);
    let inviteAccepted = false;
    let inviteReason: string | null = null;
    let inviteId: string | null = null;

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

    if (inviteCode && !hasConsumedInvite) {
      const validation = await validateInviteToken(inviteCode);
      if (validation.valid) {
        inviteId = validation.inviteId ?? null;
        if (req.user?.id) {
          const consumed = await consumeInviteToken(inviteCode, req.user.id);
          if (consumed.valid) {
            inviteAccepted = true;
            inviteId = consumed.inviteId ?? inviteId;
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

    const waitlistOnly = isWaitlistOnly(region.mode);
    const inviteRequired = isInviteRequired(region.mode);
    let allowed = false;
    let needsWaitlist = false;
    let reason = "UNKNOWN";

    if (waitlistOnly) {
      allowed = false;
      needsWaitlist = true;
      reason = "WAITLIST_ONLY";
    } else if (decisionMode === "IN_PILOT") {
      if (inviteRequired && !inviteAccepted) {
        allowed = false;
        needsWaitlist = false;
        reason = "INVITE_REQUIRED";
      } else {
        allowed = true;
        reason = hasRecentVerifiedPilot ? "RECENT_VERIFIED_PILOT" : "IN_PILOT";
      }
    } else if (decisionMode === "OUT_OF_PILOT") {
      if (inviteAccepted) {
        allowed = true;
        reason = "INVITE_ACCEPTED";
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
        ...(hasRecentVerifiedPilot ? ["RECENT_VERIFIED_PILOT"] : []),
        ...(inviteCode ? [inviteAccepted ? "INVITE_ACCEPTED" : "INVITE_REJECTED"] : []),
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

    if (req.user?.id && hasGeoInput) {
      try {
        await prisma.user.update({
          where: { id: req.user.id },
          data: {
            launchMode: decision.mode,
            launchCheckedAt: new Date(),
            launchRiskFlags: decision.riskFlags,
          },
        });
        await maybeHandleAcceptedUser(req.user.id);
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
    });
  }),
);

router.post("/waitlist", validateBody(waitlistSchema), asyncHandler(async (req, res) => {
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

  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);
  const latTrunc = truncateCoord(parsed.lat ?? null);
  const lngTrunc = truncateCoord(parsed.lng ?? null);

  await prisma.waitlistEntry.create({
    data: {
      email,
      phone,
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

  res.json({ ok: true });
}));
