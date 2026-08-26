/**
 * The first Verami beta region is statewide Texas. Keep this value in one place
 * so user-facing launch flows do not drift back to a city-specific default.
 */
export const TEXAS_LAUNCH_REGION_KEY = "texas";
export const TEXAS_LAUNCH_REGION_NAME = "Texas";

const TEXAS_ADMISSION_REASON_CODES = new Set([
  "TEXAS_STATEWIDE",
  "GPS_IN_TEXAS",
  "GPS_IN_TEXAS_COARSE",
  "IP_IN_TEXAS",
  "IP_IN_TEXAS_COARSE",
  "IP_STATE_IN_TEXAS_COARSE",
  "STATE_IN_TEXAS",
  "STATE_IN_TEXAS_COARSE",
  "ZIP_IN_TEXAS",
  // The API service uses this legacy name for a positive ZIP signal while
  // the region is configured statewide. It is still a server-issued signal.
  "ZIP_IN_PILOT_COARSE",
]);

const TEXAS_OUTSIDE_REASON_CODES = new Set([
  "GPS_OUT_OF_TEXAS",
  "IP_OUT_OF_TEXAS",
  "ZIP_OUT_OF_PILOT_COARSE",
]);

const normalizedText = (value: unknown): string =>
  typeof value === "string" ? value.trim().toUpperCase().replace(/\./g, "") : "";

/** Recognize both the USPS abbreviation and the full state name. */
export const isTexasState = (value: unknown): boolean => {
  const normalized = normalizedText(value);
  return normalized === "TX" || normalized === "TEXAS";
};

/**
 * Return true only for a server-issued Texas reason code. This lets an auth
 * callback carry a coarse state signal without putting raw coordinates in a
 * URL or trusting a client-side geography decision.
 */
export const hasTexasAdmissionSignal = (reasonCodes: readonly string[] | null | undefined): boolean =>
  Boolean(
    reasonCodes?.some((code) =>
      TEXAS_ADMISSION_REASON_CODES.has(typeof code === "string" ? code.trim().toUpperCase() : ""),
    ),
  );

/**
 * Return true only when the server has made a hard outside-Texas decision.
 * Unknown, low-accuracy, and missing-location results must not be presented
 * as a waitlist recommendation because they may be a Texas member with a
 * transient browser or network location problem.
 */
export const hasConfirmedOutsideTexasSignal = (
  mode: string | null | undefined,
  reasonCodes: readonly string[] | null | undefined,
): boolean =>
  mode === "OUT_OF_PILOT" &&
  Boolean(
    reasonCodes?.some((code) =>
      TEXAS_OUTSIDE_REASON_CODES.has(typeof code === "string" ? code.trim().toUpperCase() : ""),
    ),
  );

const normalizedZip = (value: unknown): number | null => {
  if (typeof value !== "string" && typeof value !== "number") {
    return null;
  }
  const match = String(value).trim().match(/^(\d{5})/);
  if (!match) {
    return null;
  }
  const zip = Number.parseInt(match[1], 10);
  return Number.isFinite(zip) ? zip : null;
};

/**
 * Texas has several ZIP bands rather than one contiguous USPS range. This is
 * intentionally a coarse fallback for legacy city-gated deployments; the
 * server remains authoritative for launch controls and verification.
 */
export const isTexasZip = (value: unknown): boolean => {
  const zip = normalizedZip(value);
  return zip !== null && ((zip >= 73301 && zip <= 73399) || (zip >= 75001 && zip <= 79999) || (zip >= 88501 && zip <= 88599));
};

const cityIncludesTexasState = (value: unknown): boolean => {
  const normalized = normalizedText(value);
  if (!normalized) {
    return false;
  }
  return /(?:^|[\s,-])(TX|TEXAS)(?:$|[\s,-])/.test(normalized);
};

export type LaunchLocationSignal =
  | { state?: string | null; zip?: string | null; city?: string | null }
  | null
  | undefined;

/** Return true when the user supplied an explicit, coarse Texas location signal. */
export const isTexasLocation = (location: LaunchLocationSignal): boolean =>
  Boolean(location && (isTexasState(location.state) || isTexasZip(location.zip) || cityIncludesTexasState(location.city)));
