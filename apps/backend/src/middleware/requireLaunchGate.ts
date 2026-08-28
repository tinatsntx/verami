import type { NextFunction, Request, RequestHandler, Response } from "express";
import { Prisma } from "../prismaClient";

import { prisma } from "../db/prisma";
import { launchGateConfig } from "../config/launchGate";
import {
  buildLaunchGateConfigForRegion,
  getRegionLaunchConfig,
  isInviteRequired,
  isWaitlistOnly,
  projectEffectiveRegionLaunchConfig,
} from "../services/launchConfig";
import { rcfaEnabled } from "../config/flags";
import { buildRiskFlagRecords, normalizeRiskFlags } from "../services/launchRisk";
import { evaluateLaunchGate, type LaunchMode } from "../services/launchGate";
import { getRequestIp } from "../services/requestIp";
import { lookupIpGeo } from "../services/ipGeo";
import { consumeInviteToken, validateInviteToken } from "../services/inviteService";
import { evaluateAdmissionControls } from "../services/launchControls";
import { isGodModeRequest } from "../services/godMode";
import { AppError, asyncHandler } from "./errors";

type LaunchUser = {
  launchMode: string | null;
  launchRiskFlags: unknown;
  inviteConsumedAt: Date | null;
  inviteId: string | null;
  valuesMap?: { map: unknown } | null;
};

const readInviteToken = (req: Request): string | null => {
  const header = req.headers["x-invite-token"];
  if (typeof header === "string") {
    const trimmed = header.trim();
    return trimmed.length ? trimmed : null;
  }
  if (Array.isArray(header) && header.length) {
    const trimmed = header[0].trim();
    return trimmed.length ? trimmed : null;
  }
  return null;
};

const isDbSchemaMissingError = (error: unknown): boolean => {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === "P2021" || error.code === "P2022")
  );
};

const normalizeRcfaStatus = (value: unknown): string => {
  if (typeof value !== "string") return "NOT_STARTED";
  return value.trim().toUpperCase();
};

const buildRcfaRequiredReason = (status: string): string => {
  if (status === "IN_PROGRESS") {
    return "RCFA_IN_PROGRESS";
  }
  if (status === "SKIPPED") {
    return "RCFA_SKIPPED";
  }
  return "RCFA_REQUIRED";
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

const normalizeNumericFromValuesMap = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = typeof value === "string" ? Number.parseFloat(value) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
};

type StoredLaunchLocation = {
  zip: string | null;
  lat: number | null;
  lng: number | null;
  city: string | null;
  state: string | null;
};

const readStoredLaunchLocation = async (userId: string): Promise<StoredLaunchLocation> => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { valuesMap: { select: { map: true } } },
    });

    const valuesMap = (user?.valuesMap?.map ?? null) as Record<string, unknown> | null;
    if (!valuesMap) return { zip: null, lat: null, lng: null, city: null, state: null };

    const zip =
      normalizeZipFromValuesMap(typeof valuesMap.postal_code === "string" ? valuesMap.postal_code : undefined) ||
      normalizeZipFromValuesMap(typeof valuesMap.postalCode === "string" ? valuesMap.postalCode : undefined) ||
      normalizeZipFromValuesMap(typeof valuesMap.zip === "string" ? valuesMap.zip : undefined) ||
      normalizeZipFromValuesMap(typeof (valuesMap.zip_code as string | undefined) === "string" ? (valuesMap.zip_code as string) : undefined) ||
      normalizeZipFromValuesMap(typeof (valuesMap.zipCode as string | undefined) === "string" ? (valuesMap.zipCode as string) : undefined) ||
      normalizeZipFromValuesMap(typeof (valuesMap.postalCode as string | undefined) === "string" ? (valuesMap.postalCode as string) : undefined);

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

const normalizeMode = (value: string | null | undefined): LaunchMode | null => {
  if (value === "IN_PILOT" || value === "OUT_OF_PILOT" || value === "UNKNOWN") return value;
  return null;
};

function buildLaunchControlError(regionName: string, reason: string, fallbackMessage: string | null): AppError {
  return new AppError(403, "FORBIDDEN", fallbackMessage ?? "Pilot access is unavailable right now.", {
    reason,
    pilotRegionName: regionName,
    fallbackMessage,
    waitlistUrl: "/waitlist",
  });
}

export const requireLaunchAccess = (regionKey: string = launchGateConfig.pilotRegionKey): RequestHandler => {
  return asyncHandler(async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const skipLaunchGate =
      process.env.NODE_ENV !== "production";
    if (skipLaunchGate) {
      next();
      return;
    }

    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }
    if (await isGodModeRequest(req)) {
      next();
      return;
    }

    const region = projectEffectiveRegionLaunchConfig(await getRegionLaunchConfig(regionKey));
    const pilotRegionName = region.name;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { launchMode: true, launchRiskFlags: true, inviteConsumedAt: true, inviteId: true, valuesMap: { select: { map: true } } },
    }) as LaunchUser | null;
    if (!user) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }

    const launchMode = normalizeMode(user?.launchMode);
    const existingAdmittedUser = launchMode === "IN_PILOT" || Boolean(user.inviteConsumedAt && user.inviteId);
    if (existingAdmittedUser) {
      next();
      return;
    }

    if (isWaitlistOnly(region.mode)) {
      throw new AppError(403, "FORBIDDEN", "Pilot is waitlist-only", {
        reason: "WAITLIST_ONLY",
        pilotRegionName,
        waitlistUrl: "/waitlist",
        fallbackMessage: region.fallbackMessage ?? null,
      });
    }

    let resolvedMode: LaunchMode | null = launchMode;
    let resolvedRiskFlags: string[] | undefined;

    if (!launchMode || launchMode === "UNKNOWN" || launchMode === "OUT_OF_PILOT") {
      const storedLocation = await readStoredLaunchLocation(userId);
      const ip = getRequestIp(req);
      const ipGeo = lookupIpGeo(ip);
      const decision = evaluateLaunchGate(
        {
          lat: storedLocation.lat,
          lng: storedLocation.lng,
          zip: storedLocation.zip,
          city: storedLocation.city,
          state: storedLocation.state,
          ipGeo,
        },
        buildLaunchGateConfigForRegion(region),
      );
      resolvedMode = decision.mode;
      resolvedRiskFlags = decision.riskFlags;
    }

    if (!resolvedMode) {
      throw new AppError(428, "PRECONDITION_REQUIRED", "Launch check required", {
        reason: "GEO_REQUIRED",
        pilotRegionName,
      });
    }

    if (resolvedMode !== launchMode && resolvedMode === "IN_PILOT") {
      try {
        await prisma.user.update({
          where: { id: userId },
          data: {
            launchMode: resolvedMode,
            launchRegionKey: region.regionKey,
            launchCheckedAt: new Date(),
            launchRiskFlags: buildRiskFlagRecords(resolvedRiskFlags ?? [], new Date()),
          },
        });
      } catch (error) {
        console.warn("[launch] failed to persist fallback launch state", error);
      }
    }

    if (resolvedMode === "UNKNOWN") {
      throw new AppError(428, "PRECONDITION_REQUIRED", "Launch check required", {
        reason: "GEO_REQUIRED",
        pilotRegionName,
      });
    }

    const inviteRequired = isInviteRequired(region.mode);
    const inviteToken = readInviteToken(req);
    const hasInvite = Boolean(user.inviteConsumedAt && user.inviteId);

    const attemptInvite = async (): Promise<{
      state: "accepted" | "missing" | "invalid" | "blocked";
      reason?: string | null;
      fallbackMessage?: string | null;
    }> => {
      if (hasInvite) {
        return { state: "accepted" };
      }
      if (!inviteToken) {
        return { state: "missing" };
      }
      const controls = await evaluateAdmissionControls({
        region,
        path: "invite",
      });
      if (controls.blocked) {
        return {
          state: "blocked",
          reason: controls.reason,
          fallbackMessage: controls.fallbackMessage,
        };
      }
      const validation = await validateInviteToken(inviteToken);
      if (!validation.valid) {
        console.info("[launch] invite rejected", { userId, reason: validation.reason });
        return { state: "invalid" };
      }
      const consumed = await consumeInviteToken(inviteToken, userId);
      if (!consumed.valid) {
        console.info("[launch] invite consume failed", { userId, reason: consumed.reason });
        return { state: "invalid" };
      }
      await prisma.user.update({
        where: { id: userId },
        data: {
          launchRegionKey: region.regionKey,
        },
      });
      return { state: "accepted" };
    };

    if (resolvedMode === "IN_PILOT") {
      if (inviteRequired) {
        const inviteState = await attemptInvite();
        if (inviteState.state === "missing") {
          throw new AppError(403, "FORBIDDEN", "Invite required", { reason: "INVITE_REQUIRED" });
        }
        if (inviteState.state === "invalid") {
          throw new AppError(403, "FORBIDDEN", "Invite invalid", { reason: "INVITE_INVALID" });
        }
        if (inviteState.state === "blocked") {
          throw buildLaunchControlError(
            pilotRegionName,
            inviteState.reason ?? "INVITES_PAUSED",
            inviteState.fallbackMessage ?? null,
          );
        }
      } else {
        const controls = await evaluateAdmissionControls({
          region,
          path: "admit",
        });
        if (controls.blocked) {
          throw buildLaunchControlError(
            pilotRegionName,
            controls.reason ?? "ADMITS_PAUSED",
            controls.fallbackMessage,
          );
        }
      }
      return next();
    }

    if (!inviteRequired) {
      throw new AppError(403, "FORBIDDEN", "Outside pilot region", {
        reason: "OUT_OF_PILOT",
        pilotRegionName,
        waitlistUrl: "/waitlist",
      });
    }

    const inviteState = await attemptInvite();
    if (inviteState.state === "accepted") {
      return next();
    }
    if (inviteState.state === "blocked") {
      throw buildLaunchControlError(
        pilotRegionName,
        inviteState.reason ?? "INVITES_PAUSED",
        inviteState.fallbackMessage ?? null,
      );
    }
    if (inviteState.state === "invalid") {
      throw new AppError(403, "FORBIDDEN", "Invite invalid", { reason: "INVITE_INVALID" });
    }

    throw new AppError(403, "FORBIDDEN", "Outside pilot region", {
      reason: "OUT_OF_PILOT",
      pilotRegionName,
      waitlistUrl: "/waitlist",
    });
  });
};

export const requireLaunchGate = (): RequestHandler => requireLaunchAccess();

export const requireRcfaComplete = (): RequestHandler => {
  if (!rcfaEnabled()) {
    return (_req: Request, _res: Response, next: NextFunction) => {
      next();
    };
  }

  return asyncHandler(async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const skipRcfaGate =
      process.env.NODE_ENV !== "production";
    if (skipRcfaGate) {
      next();
      return;
    }

    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }
    if (await isGodModeRequest(req)) {
      next();
      return;
    }

    let rcfaStatus = "NOT_STARTED";
    try {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { rcfaStatus: true } });
      rcfaStatus = normalizeRcfaStatus(user?.rcfaStatus);
    } catch (error) {
      if (isDbSchemaMissingError(error)) {
        const safeError = error instanceof Error ? error : new Error(String(error));
        console.error("[rcfa] rcfaStatus column missing, failing closed", {
          userId,
          error: safeError.message,
        });
        throw new AppError(503, "RCFA_UNAVAILABLE", "RCFA completion cannot be verified", {
          reason: "RCFA_STATUS_SCHEMA_UNAVAILABLE",
          retryable: true,
        });
      }
      throw error;
    }

    if (rcfaStatus === "COMPLETED") {
      next();
      return;
    }

    throw new AppError(428, "RCFA_REQUIRED", "RCFA completion is required", {
      reason: buildRcfaRequiredReason(rcfaStatus),
      rcfaStatus,
    });
  });
};

export const requireHighTrust = (): RequestHandler => {
  return asyncHandler(async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const skipLaunchGate =
      process.env.NODE_ENV !== "production";
    if (skipLaunchGate) {
      next();
      return;
    }

    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
    }
    if (await isGodModeRequest(req)) {
      next();
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { launchRiskFlags: true },
    }) as LaunchUser | null;

    const riskFlags = normalizeRiskFlags(user?.launchRiskFlags);
    if (riskFlags.includes("GPS_IP_MISMATCH")) {
      throw new AppError(403, "FORBIDDEN", "Additional verification required", {
        reason: "ADDITIONAL_VERIFICATION_REQUIRED",
      });
    }

    next();
  });
};
