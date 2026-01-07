type LaunchMode = "WAITLIST_ONLY" | "INVITE_ONLY" | "PUBLIC";

type LaunchGateConfig = {
  allowedCountryCodes: string[];
  pilotRegionKey: string;
  pilotRegionName: string;
  pilotCenterLat: number;
  pilotCenterLng: number;
  pilotRadiusMiles: number;
  geoMismatchThresholdMiles: number;
  maxGpsAccuracyMeters: number;
  zipPrefixesInPilot: string[];
  defaultLaunchMode: LaunchMode;
};

const parseNumber = (value: string | undefined, fallback: number): number => {
  if (!value) return fallback;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const parseList = (value: string | undefined): string[] => {
  if (!value) return [];
  return value
    .split(",")
    .map((entry) => entry.trim().toUpperCase())
    .filter((entry) => entry.length > 0);
};

const parseLaunchMode = (value: string | undefined, fallback: LaunchMode) => {
  if (!value) return fallback;
  const normalized = value.trim().toUpperCase();
  if (normalized === "WAITLIST_ONLY" || normalized === "INVITE_ONLY" || normalized === "PUBLIC") {
    return normalized as LaunchMode;
  }
  return fallback;
};

const nodeEnv = process.env.NODE_ENV ?? "development";
const defaultMode = nodeEnv === "test" ? "PUBLIC" : parseLaunchMode(process.env.LAUNCH_MODE_DEFAULT, "INVITE_ONLY");

export const launchGateConfig: LaunchGateConfig = {
  allowedCountryCodes: parseList(process.env.ALLOWED_COUNTRY_CODES ?? "US"),
  pilotRegionKey: (process.env.PILOT_REGION_KEY ?? "dfw").trim().toLowerCase(),
  pilotRegionName: (process.env.PILOT_REGION_NAME ?? "Dallas-Fort Worth").trim(),
  pilotCenterLat: parseNumber(process.env.PILOT_CENTER_LAT, 32.7767),
  pilotCenterLng: parseNumber(process.env.PILOT_CENTER_LNG, -96.797),
  pilotRadiusMiles: parseNumber(process.env.PILOT_RADIUS_MILES, 40),
  geoMismatchThresholdMiles: parseNumber(process.env.GEO_MISMATCH_THRESHOLD_MILES, 100),
  maxGpsAccuracyMeters: parseNumber(process.env.GEO_MAX_ACCURACY_METERS, 5000),
  zipPrefixesInPilot: parseList(
    process.env.PILOT_ZIP_PREFIXES ?? "750,751,752,753,754,760,761,762,763,764,765"
  ),
  defaultLaunchMode: defaultMode
};

export const isInviteRequired = (mode: LaunchMode) => mode === "INVITE_ONLY";

export type { LaunchGateConfig, LaunchMode };
