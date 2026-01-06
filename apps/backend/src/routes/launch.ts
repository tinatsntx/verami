import { Router } from "express";
import { z } from "zod";

import { prisma } from "../db/prisma";
import { optionalAuthMiddleware } from "../middleware/auth";
import { evaluateLaunchGate } from "../services/launchGate";
import { lookupIpGeo } from "../services/ipGeo";
import { getRequestIp } from "../services/requestIp";
import { buildLaunchGateConfigForRegion, getRegionLaunchConfig, isInviteRequired } from "../services/launchConfig";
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

router.post("/geo-check", async (req, res) => {
  const parsed = geoCheckSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: "invalid_payload" });
    return;
  }

  const region = await getRegionLaunchConfig();
  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);

  const decision = evaluateLaunchGate({
    lat: parsed.data.lat ?? null,
    lng: parsed.data.lng ?? null,
    accuracyMeters: parsed.data.accuracyMeters ?? null,
    zip: parsed.data.zip ?? null,
    ipGeo,
  }, buildLaunchGateConfigForRegion(region));

  if (req.user?.id) {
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

  const requestId =
    (typeof req.headers["x-request-id"] === "string" && req.headers["x-request-id"]) ||
    (typeof req.headers["x-amzn-trace-id"] === "string" && req.headers["x-amzn-trace-id"]) ||
    null;

  console.info("[launch] geo-check", {
    requestId,
    userId: req.user?.id ?? null,
    ipCountry: ipGeo?.country ?? null,
    gpsInPilot: decision.reasonCodes.includes("GPS_IN_PILOT"),
    ipInUS: ipGeo?.country ? ipGeo.country.toUpperCase() === "US" : null,
    riskFlags: decision.riskFlags,
    reasonCodes: decision.reasonCodes,
  });

  res.json({
    ok: true,
    allowed: decision.allowed,
    mode: decision.mode,
    pilotRegionName: region.name,
    reasonCodes: decision.reasonCodes,
    riskFlags: decision.riskFlags,
    recommendedNextStep: decision.recommendedNextStep,
  });
});

router.get("/status", async (req, res) => {
  const regionKey = typeof req.query.region === "string" ? req.query.region : null;
  const region = await getRegionLaunchConfig(regionKey);
  res.json({
    regionKey: region.regionKey,
    name: region.name,
    mode: region.mode,
    inviteRequired: isInviteRequired(region.mode),
    radiusMiles: region.radiusMiles,
  });
});

router.post("/waitlist", async (req, res) => {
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

  const ip = getRequestIp(req);
  const ipGeo = lookupIpGeo(ip);
  const latTrunc = truncateCoord(parsed.data.lat ?? null);
  const lngTrunc = truncateCoord(parsed.data.lng ?? null);

  await prisma.waitlistEntry.create({
    data: {
      email,
      phone,
      source: parsed.data.source ?? "unknown",
      ip: ipGeo?.ip ?? ip ?? null,
      userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : null,
      ipCountry: ipGeo?.country ?? null,
      ipRegion: ipGeo?.region ?? null,
      ipCity: ipGeo?.city ?? null,
      latTrunc,
      lngTrunc,
      zip: parsed.data.zip ?? null,
    },
  });

  res.json({ ok: true });
});
