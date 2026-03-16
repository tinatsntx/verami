import { Prisma, type LaunchAccessMode, type RegionLaunchConfig } from "../prismaClient";

import { launchGateConfig } from "../config/launchGate";
import { prisma } from "../db/prisma";

type RegionConfigDefaults = Prisma.RegionLaunchConfigCreateInput;

const normalizeRegionKey = (regionKey?: string | null): string => {
  const key = (regionKey ?? launchGateConfig.pilotRegionKey).trim().toLowerCase();
  return key.length ? key : launchGateConfig.pilotRegionKey;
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
  mode: launchGateConfig.defaultLaunchMode as LaunchAccessMode,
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
  mode: launchGateConfig.defaultLaunchMode as LaunchAccessMode,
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
  return {
    ...launchGateConfig,
    pilotRegionName: region.name,
    pilotCenterLat: region.centerLat,
    pilotCenterLng: region.centerLng,
    pilotRadiusMiles: region.radiusMiles,
    zipPrefixesInPilot: regionZipPrefixes.length ? regionZipPrefixes : launchGateConfig.zipPrefixesInPilot,
    pilotCities: regionPilotCities.length ? regionPilotCities : launchGateConfig.pilotCities,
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
    return regions;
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
