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
  pilotCities: string[];
  defaultLaunchMode: "WAITLIST_ONLY" | "INVITE_ONLY" | "PUBLIC";
  ignoreInviteRequirement: boolean;
  promoteVerifiedWauThreshold: number;
  promoteMaxReportsPer100Wau: number;
  promoteMinConsecutiveDays: number;
};

export const TEXAS_LAUNCH_REGION_KEY = "texas";
export const TEXAS_LAUNCH_REGION_NAME = "Texas";

const LEGACY_TEXAS_REGION_KEYS = new Set(["dfw", "dallas", "dallas-fort-worth"]);
const LEGACY_TEXAS_REGION_NAMES = new Set(["dfw", "dallas", "dallas-fort-worth", "dallas fort worth"]);

/**
 * Keep old links, environment values, and operator bookmarks working while
 * ensuring the persisted launch region has one canonical statewide key.
 */
export const normalizeLaunchRegionKey = (value?: string | null): string => {
  const normalized = (value ?? "").trim().toLowerCase();
  if (!normalized) return TEXAS_LAUNCH_REGION_KEY;
  return LEGACY_TEXAS_REGION_KEYS.has(normalized) ? TEXAS_LAUNCH_REGION_KEY : normalized;
};

const normalizeLaunchRegionName = (value?: string | null): string => {
  const normalized = (value ?? "").trim().toLowerCase();
  return LEGACY_TEXAS_REGION_NAMES.has(normalized)
    ? TEXAS_LAUNCH_REGION_NAME
    : (value ?? "").trim() || TEXAS_LAUNCH_REGION_NAME;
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

const normalizePilotCity = (value: string): string => {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\W_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

const parsePilotCities = (value: string | undefined): string[] => {
  if (!value) {
    // City names are not a statewide boundary. Texas eligibility is based on
    // the state polygon, a Texas ZIP, or a trusted state/IP signal instead of
    // maintaining the former metro-only city allow-list.
    return [];
  }

  return value
    .split(",")
    .map((entry) => normalizePilotCity(entry))
    .filter((entry) => entry.length > 0);
};

const parseLaunchMode = (value: string | undefined, fallback: LaunchGateConfig["defaultLaunchMode"]) => {
  if (!value) return fallback;
  const normalized = value.trim().toUpperCase();
  if (normalized === "WAITLIST_ONLY" || normalized === "INVITE_ONLY" || normalized === "PUBLIC") {
    return normalized;
  }
  return fallback;
};

const nodeEnv = process.env.NODE_ENV ?? "development";
const parseBoolean = (value: string | undefined): boolean => {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
};

const ignoreInviteRequirement =
  parseBoolean(process.env.LAUNCH_IGNORE_INVITES) || parseBoolean(process.env.LAUNCH_PUBLIC_BETA) || parseBoolean(process.env.PUBLIC_BETA_MODE);
const defaultMode =
  nodeEnv === "test" || ignoreInviteRequirement
    ? "PUBLIC"
    : parseLaunchMode(process.env.LAUNCH_MODE_DEFAULT, "PUBLIC");

export const launchGateConfig: LaunchGateConfig = {
  allowedCountryCodes: parseList(process.env.ALLOWED_COUNTRY_CODES ?? "US"),
  pilotRegionKey: normalizeLaunchRegionKey(process.env.PILOT_REGION_KEY),
  pilotRegionName: normalizeLaunchRegionName(process.env.PILOT_REGION_NAME),
  // These coordinates remain a stable centroid for distance display and
  // legacy operator metrics. Eligibility uses the statewide outline below,
  // rather than expanding a radius around one Texas city.
  pilotCenterLat: parseNumber(process.env.PILOT_CENTER_LAT, 31.0),
  pilotCenterLng: parseNumber(process.env.PILOT_CENTER_LNG, -99.9),
  // Retained for distance display and non-statewide legacy regions. For the
  // canonical Texas region, the evaluator uses the state outline, not this
  // radius (the API exposes coverage explicitly). The statewide value keeps
  // older clients' distance metadata from looking metro-limited during rollout.
  pilotRadiusMiles: parseNumber(process.env.PILOT_RADIUS_MILES, 450),
  geoMismatchThresholdMiles: parseNumber(process.env.GEO_MISMATCH_THRESHOLD_MILES, 100),
  maxGpsAccuracyMeters: parseNumber(process.env.GEO_MAX_ACCURACY_METERS, 5000),
  zipPrefixesInPilot: parseList(
    process.env.PILOT_ZIP_PREFIXES ??
      "733,750,751,752,753,754,755,756,757,758,759,760,761,762,763,764,765,766,767,768,769,770,771,772,773,774,775,776,777,778,779,780,781,782,783,784,785,786,787,788,789,790,791,792,793,794,795,796,797,798,799,885",
  ),
  pilotCities: parsePilotCities(process.env.PILOT_CITIES),
  defaultLaunchMode: defaultMode,
  ignoreInviteRequirement,
  promoteVerifiedWauThreshold: parseNumber(process.env.PILOT_PROMOTE_WAU_THRESHOLD, 300),
  promoteMaxReportsPer100Wau: parseNumber(process.env.PILOT_PROMOTE_REPORTS_PER_100, 5),
  promoteMinConsecutiveDays: parseNumber(process.env.PILOT_PROMOTE_MIN_DAYS, 3),
};

export type { LaunchGateConfig };
