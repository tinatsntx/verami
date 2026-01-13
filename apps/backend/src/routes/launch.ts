import { Router } from "express";
import { z } from "zod";

import { prisma } from "../db/prisma";
import { optionalAuthMiddleware } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errors";
import { validateBody, validateQuery } from "../middleware/validate";
import { evaluateLaunchGate } from "../services/launchGate";
import { lookupIpGeo } from "../services/ipGeo";
import { getRequestIp } from "../services/requestIp";
import { buildLaunchGateConfigForRegion, getRegionLaunchConfig, isInviteRequired } from "../services/launchConfig";
import { buildRiskFlagRecords, requiresStepUp } from "../services/launchRisk";
import { maybeHandleAcceptedUser } from "../services/referralProgram";

export const router = Router();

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
