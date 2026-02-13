import { Prisma, type LaunchAccessMode, type RegionLaunchConfig } from "@prisma/client";

import { launchGateConfig } from "../config/launchGate";
import { prisma } from "../db/prisma";

type RegionConfigDefaults = Prisma.RegionLaunchConfigCreateInput;

const normalizeRegionKey = (regionKey?: string | null): string => {
  const key = (regionKey ?? launchGateConfig.pilotRegionKey).trim().toLowerCase();
  return key.length ? key : launchGateConfig.pilotRegionKey;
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
  updatedAt: new Date(),
  updatedByAdminId: null,
});

export const buildLaunchGateConfigForRegion = (region: RegionLaunchConfig) => ({
  ...launchGateConfig,
  pilotRegionName: region.name,
  pilotCenterLat: region.centerLat,
  pilotCenterLng: region.centerLng,
  pilotRadiusMiles: region.radiusMiles,
});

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

export function isInviteRequired(mode: LaunchAccessMode): boolean {
  if (launchGateConfig.ignoreInviteRequirement) {
    return false;
  }
  return mode === "INVITE_ONLY";
}

export function isWaitlistOnly(mode: LaunchAccessMode): boolean {
  return mode === "WAITLIST_ONLY";
}
