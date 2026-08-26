type LaunchMode = "WAITLIST_ONLY" | "INVITE_ONLY" | "PUBLIC";

type LaunchGateConfig = {
  allowedCountryCodes: string[];
  pilotRegionKey: string;
  pilotStateCodes: string[];
  pilotRegionName: string;
  pilotCenterLat: number;
  pilotCenterLng: number;
  pilotRadiusMiles: number;
  geoMismatchThresholdMiles: number;
  maxGpsAccuracyMeters: number;
  zipPrefixesInPilot: string[];
  defaultLaunchMode: LaunchMode;
  regionEnabled: boolean;
  admitsPaused: boolean;
  invitesPaused: boolean;
  newMemberDailyCap: number | null;
  activeMemberCap: number | null;
  fallbackMessage: string | null;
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

const parseBoolean = (value: string | undefined): boolean => {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
};

const parseOptionalPositiveInt = (value: string | undefined): number | null => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

/** Texas ZIP prefixes: the 733 and 885 special ranges plus 750-799. */
export const TEXAS_ZIP_PREFIXES = [
  "733",
  ...Array.from({ length: 50 }, (_, index) => String(750 + index)),
  "885"
];

const parseLaunchMode = (value: string | undefined, fallback: LaunchMode) => {
  if (!value) return fallback;
  const normalized = value.trim().toUpperCase();
  if (normalized === "WAITLIST_ONLY" || normalized === "INVITE_ONLY" || normalized === "PUBLIC") {
    return normalized as LaunchMode;
  }
  return fallback;
};

const nodeEnv = process.env.NODE_ENV ?? "development";
const configuredRegionKey = (process.env.PILOT_REGION_KEY ?? "texas").trim().toLowerCase();
const configuredRegionName = (process.env.PILOT_REGION_NAME ?? "Texas").trim();
const configuredStateCodes = parseList(process.env.PILOT_STATE_CODES ?? "TX");
const isTexasLaunch =
  configuredRegionKey === "texas" ||
  configuredRegionName.toLowerCase() === "texas" ||
  configuredStateCodes.includes("TX");

/**
 * Texas is a public statewide beta. Keep this invariant at configuration
 * time so a stale waitlist/invite/paused environment cannot close the gate.
 * Non-Texas deployments retain their configured launch controls.
 */
const configuredLaunchMode =
  nodeEnv === "test"
    ? "PUBLIC"
    : parseBoolean(process.env.PILOT_WAITLIST_ONLY)
      ? "WAITLIST_ONLY"
      : parseLaunchMode(process.env.LAUNCH_MODE_DEFAULT, "PUBLIC");

export const launchGateConfig: LaunchGateConfig = {
  allowedCountryCodes: parseList(process.env.ALLOWED_COUNTRY_CODES ?? "US"),
  pilotRegionKey: isTexasLaunch ? "texas" : configuredRegionKey,
  pilotStateCodes: isTexasLaunch ? ["TX"] : configuredStateCodes,
  pilotRegionName: isTexasLaunch ? "Texas" : configuredRegionName,
  // Retained for legacy distance display and non-statewide consumers. Texas
  // eligibility uses the state outline below, never this radius.
  pilotCenterLat: parseNumber(process.env.PILOT_CENTER_LAT, 31.0),
  pilotCenterLng: parseNumber(process.env.PILOT_CENTER_LNG, -99.9),
  pilotRadiusMiles: parseNumber(process.env.PILOT_RADIUS_MILES, 450),
  geoMismatchThresholdMiles: parseNumber(process.env.GEO_MISMATCH_THRESHOLD_MILES, 100),
  maxGpsAccuracyMeters: parseNumber(process.env.GEO_MAX_ACCURACY_METERS, 5000),
  zipPrefixesInPilot: parseList(
    isTexasLaunch ? TEXAS_ZIP_PREFIXES.join(",") : process.env.PILOT_ZIP_PREFIXES ?? TEXAS_ZIP_PREFIXES.join(",")
  ),
  // Texas must remain public regardless of stale launch-control env values.
  // Preserve the existing test-mode behavior and non-Texas configuration.
  defaultLaunchMode: isTexasLaunch ? "PUBLIC" : configuredLaunchMode,
  regionEnabled: isTexasLaunch ? true : !parseBoolean(process.env.PILOT_REGION_DISABLED),
  admitsPaused: isTexasLaunch ? false : parseBoolean(process.env.PILOT_ADMITS_PAUSED),
  invitesPaused: isTexasLaunch ? false : parseBoolean(process.env.PILOT_INVITES_PAUSED),
  newMemberDailyCap: isTexasLaunch ? null : parseOptionalPositiveInt(process.env.PILOT_NEW_MEMBER_DAILY_CAP),
  activeMemberCap: isTexasLaunch ? null : parseOptionalPositiveInt(process.env.PILOT_ACTIVE_MEMBER_CAP),
  fallbackMessage: isTexasLaunch ? null : process.env.PILOT_FALLBACK_MESSAGE?.trim() || null
};

export const isInviteRequired = (mode: LaunchMode) => mode === "INVITE_ONLY";

export type { LaunchGateConfig, LaunchMode };
