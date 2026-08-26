import { Prisma, type LaunchAccessMode, type RegionLaunchConfig } from "../prismaClient";

import {
  launchGateConfig,
  normalizeLaunchRegionKey,
  TEXAS_LAUNCH_REGION_KEY,
  TEXAS_LAUNCH_REGION_NAME,
} from "../config/launchGate";
import { prisma } from "../db/prisma";

type RegionConfigDefaults = Prisma.RegionLaunchConfigCreateInput;

const truthy = new Set(["1", "true", "yes", "on"]);

const normalizeRegionKey = (regionKey?: string | null): string => {
  return normalizeLaunchRegionKey(regionKey ?? launchGateConfig.pilotRegionKey);
};

const normalizePilotCity = (value: string): string | null => {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[\W_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return normalized.length ? normalized : null;
};

const normalizeZipPrefix = (value: string): string | null => {
  const matched = value.trim().match(/^\d{3,5}/);
  return matched ? matched[0] : null;
};

const envEnabled = (name: string): boolean => {
  const value = process.env[name];
  return typeof value === "string" ? truthy.has(value.trim().toLowerCase()) : false;
};

const parseOptionalPositiveInt = (name: string): number | null => {
  const parsed = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const parseStringListJson = (
  value: Prisma.JsonValue | null | undefined,
  normalizer: (entry: string) => string | null,
): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  const deduped = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") {
      continue;
    }
    const normalized = normalizer(item);
    if (normalized) {
      deduped.add(normalized);
    }
  }
  return Array.from(deduped);
};

export const sanitizePilotCities = (values: unknown): string[] => {
  if (!Array.isArray(values)) {
    return [];
  }
  const deduped = new Set<string>();
  for (const entry of values) {
    if (typeof entry !== "string") {
      continue;
    }
    const normalized = normalizePilotCity(entry);
    if (normalized) {
      deduped.add(normalized);
    }
  }
  return Array.from(deduped);
};

export const sanitizeZipPrefixes = (values: unknown): string[] => {
  if (!Array.isArray(values)) {
    return [];
  }
  const deduped = new Set<string>();
  for (const entry of values) {
    if (typeof entry !== "string") {
      continue;
    }
    const normalized = normalizeZipPrefix(entry);
    if (normalized) {
      deduped.add(normalized);
    }
  }
  return Array.from(deduped);
};

const buildDefaultRegionConfig = (regionKey: string): RegionConfigDefaults => ({
  regionKey,
  name: launchGateConfig.pilotRegionName,
  centerLat: launchGateConfig.pilotCenterLat,
  centerLng: launchGateConfig.pilotCenterLng,
  radiusMiles: launchGateConfig.pilotRadiusMiles,
  mode: (envEnabled("PILOT_WAITLIST_ONLY") ? "WAITLIST_ONLY" : launchGateConfig.defaultLaunchMode) as LaunchAccessMode,
  regionEnabled: !envEnabled("PILOT_REGION_DISABLED"),
  admitsPaused: envEnabled("PILOT_ADMITS_PAUSED"),
  invitesPaused: envEnabled("PILOT_INVITES_PAUSED"),
  newMemberDailyCap: parseOptionalPositiveInt("PILOT_NEW_MEMBER_DAILY_CAP"),
  activeMemberCap: parseOptionalPositiveInt("PILOT_ACTIVE_MEMBER_CAP"),
  fallbackMessage: process.env.PILOT_FALLBACK_MESSAGE?.trim() || null,
  autoPromoteEnabled: false,
  promoteCriteriaJson: Prisma.DbNull,
  zipPrefixesJson: launchGateConfig.zipPrefixesInPilot,
  pilotCitiesJson: launchGateConfig.pilotCities,
});

const buildDefaultRegionRecord = (regionKey: string): RegionLaunchConfig => ({
  regionKey,
  name: launchGateConfig.pilotRegionName,
  centerLat: launchGateConfig.pilotCenterLat,
  centerLng: launchGateConfig.pilotCenterLng,
  radiusMiles: launchGateConfig.pilotRadiusMiles,
  mode: (envEnabled("PILOT_WAITLIST_ONLY") ? "WAITLIST_ONLY" : launchGateConfig.defaultLaunchMode) as LaunchAccessMode,
  regionEnabled: !envEnabled("PILOT_REGION_DISABLED"),
  admitsPaused: envEnabled("PILOT_ADMITS_PAUSED"),
  invitesPaused: envEnabled("PILOT_INVITES_PAUSED"),
  newMemberDailyCap: parseOptionalPositiveInt("PILOT_NEW_MEMBER_DAILY_CAP"),
  activeMemberCap: parseOptionalPositiveInt("PILOT_ACTIVE_MEMBER_CAP"),
  fallbackMessage: process.env.PILOT_FALLBACK_MESSAGE?.trim() || null,
  autoPromoteEnabled: false,
  promoteCriteriaJson: null,
  zipPrefixesJson: launchGateConfig.zipPrefixesInPilot,
  pilotCitiesJson: launchGateConfig.pilotCities,
  updatedAt: new Date(),
  updatedByAdminId: null,
});

export const buildLaunchGateConfigForRegion = (region: RegionLaunchConfig) => {
  const regionZipPrefixes = parseStringListJson(region.zipPrefixesJson, normalizeZipPrefix);
  const regionPilotCities = parseStringListJson(region.pilotCitiesJson, normalizePilotCity);
  const normalizedRegionKey = normalizeRegionKey(region.regionKey);
  return {
    ...launchGateConfig,
    pilotRegionKey: normalizedRegionKey,
    pilotRegionName:
      normalizedRegionKey === TEXAS_LAUNCH_REGION_KEY ? TEXAS_LAUNCH_REGION_NAME : region.name,
    pilotCenterLat: region.centerLat,
    pilotCenterLng: region.centerLng,
    pilotRadiusMiles: region.radiusMiles,
    zipPrefixesInPilot: regionZipPrefixes.length ? regionZipPrefixes : launchGateConfig.zipPrefixesInPilot,
    pilotCities: regionPilotCities.length ? regionPilotCities : launchGateConfig.pilotCities,
  };
};

/**
 * Return the controls that apply to a member-facing launch decision.
 *
 * Texas is the canonical statewide beta region.  Keep the persisted launch
 * controls available to operators for audit/history, but never allow an
 * operator toggle (mode, pause, disable, invite requirement, or capacity
 * cap) to close registration or returning-member access for this region.
 * Callers that make an admission decision should use this projection before
 * reading launch controls.
 */
export const projectEffectiveRegionLaunchConfig = (
  region: RegionLaunchConfig,
): RegionLaunchConfig => {
  if (normalizeRegionKey(region.regionKey) !== TEXAS_LAUNCH_REGION_KEY) {
    return region;
  }

  return {
    ...region,
    regionKey: TEXAS_LAUNCH_REGION_KEY,
    name: TEXAS_LAUNCH_REGION_NAME,
    mode: "PUBLIC",
    regionEnabled: true,
    admitsPaused: false,
    invitesPaused: false,
    newMemberDailyCap: null,
    activeMemberCap: null,
    fallbackMessage: null,
  };
};

export async function ensureRegionLaunchConfig(regionKey?: string | null): Promise<RegionLaunchConfig> {
  const key = normalizeRegionKey(regionKey);
  const delegate = prisma?.regionLaunchConfig;
  const canFind = typeof delegate?.findUnique === "function";
  const canCreate = typeof delegate?.create === "function";
  if (!canFind || !canCreate) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("RegionLaunchConfig model is unavailable in Prisma client.");
    }
    return buildDefaultRegionRecord(key);
  }
  const existing = await delegate.findUnique({ where: { regionKey: key } });
  if (existing) return existing;

  try {
    return await delegate.create({
      data: buildDefaultRegionConfig(key),
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const fallback = await delegate.findUnique({ where: { regionKey: key } });
      if (fallback) return fallback;
    }
    throw error;
  }
}

export async function getRegionLaunchConfig(regionKey?: string | null): Promise<RegionLaunchConfig> {
  const key = normalizeRegionKey(regionKey);
  return ensureRegionLaunchConfig(key);
}

export async function listRegionLaunchConfigs(): Promise<RegionLaunchConfig[]> {
  const delegate = prisma?.regionLaunchConfig;
  const canFindMany = typeof delegate?.findMany === "function";
  if (!canFindMany) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("RegionLaunchConfig model is unavailable in Prisma client.");
    }
    return [buildDefaultRegionRecord(launchGateConfig.pilotRegionKey)];
  }

  const regions = await delegate.findMany({
    orderBy: { regionKey: "asc" },
  });
  if (regions.length) {
    // Migrations canonicalize legacy DFW rows, but normalize here as well so
    // stale data cannot cause a new `dfw` row or persist that key on a user
    // during a rolling deployment. Prefer an already-canonical row if both
    // keys briefly coexist.
    const canonical = new Map<string, RegionLaunchConfig>();
    for (const region of regions) {
      const normalizedKey = normalizeRegionKey(region.regionKey);
      const normalizedRegion =
        normalizedKey === region.regionKey
          ? region
          : {
              ...region,
              regionKey: normalizedKey,
              name:
                normalizedKey === TEXAS_LAUNCH_REGION_KEY ? TEXAS_LAUNCH_REGION_NAME : region.name,
            };
      const existing = canonical.get(normalizedKey);
      if (!existing || region.regionKey === normalizedKey) {
        canonical.set(normalizedKey, normalizedRegion);
      }
    }
    return Array.from(canonical.values()).sort((a, b) => a.regionKey.localeCompare(b.regionKey));
  }
  return [await ensureRegionLaunchConfig(launchGateConfig.pilotRegionKey)];
}

export function isInviteRequired(mode: LaunchAccessMode): boolean {
  if (launchGateConfig.ignoreInviteRequirement) {
    return false;
  }
  return mode === "INVITE_ONLY";
}

export function isWaitlistOnly(mode: LaunchAccessMode): boolean {
  return mode === "WAITLIST_ONLY";
}
