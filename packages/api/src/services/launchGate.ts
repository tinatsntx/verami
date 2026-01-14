import { launchGateConfig, type LaunchGateConfig } from "../config/launchGate";
import type { IpGeo } from "./ipGeo";

export type LaunchMode = "IN_PILOT" | "OUT_OF_PILOT" | "UNKNOWN";

export type LaunchGateInput = {
  lat?: number | null;
  lng?: number | null;
  accuracyMeters?: number | null;
  zip?: string | null;
  ipGeo?: IpGeo | null;
};

export type LaunchGateDecision = {
  allowed: boolean;
  mode: LaunchMode;
  pilotRegionName: string;
  reasonCodes: string[];
  riskFlags: string[];
  vpnLikely: boolean;
  riskScore: number;
  recommendedAction: "ALLOW" | "ALLOW_STEP_UP" | "WAITLIST";
  recommendedNextStep: "CONTINUE" | "REQUEST_GEO" | "JOIN_WAITLIST";
};

const EARTH_RADIUS_MILES = 3958.8;
const VPN_RISK_FLAG = "VPN_PROXY_LIKELY";
const STEP_UP_SCORE_THRESHOLD = 60;
const RISK_SCORE_WEIGHTS: Record<string, number> = {
  [VPN_RISK_FLAG]: 70,
  "GPS_IP_MISMATCH": 40,
  "IP_NON_US": 30,
  "LOW_ACCURACY_GPS": 10,
};

const toRadians = (value: number) => (value * Math.PI) / 180;

export const haversineMiles = (lat1: number, lng1: number, lat2: number, lng2: number): number => {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_MILES * c;
};

const normalizeZip = (zip?: string | null): string | null => {
  if (!zip) return null;
  const trimmed = zip.trim();
  if (!trimmed.length) return null;
  const match = trimmed.match(/^\d{5}/);
  return match ? match[0] : null;
};

const isZipInPilot = (zip: string | null, config: LaunchGateConfig): boolean => {
  if (!zip) return false;
  return config.zipPrefixesInPilot.some((prefix) => zip.startsWith(prefix));
};

const isInPilotRadius = (lat: number, lng: number, config: LaunchGateConfig): boolean => {
  const distance = haversineMiles(lat, lng, config.pilotCenterLat, config.pilotCenterLng);
  return distance <= config.pilotRadiusMiles;
};

const computeIpDistance = (ipGeo: IpGeo | null | undefined, lat: number, lng: number): number | null => {
  if (!ipGeo || ipGeo.latitude == null || ipGeo.longitude == null) return null;
  return haversineMiles(lat, lng, ipGeo.latitude, ipGeo.longitude);
};

const scoreLaunchRisk = (flags: string[]): number => {
  const unique = Array.from(new Set(flags));
  const score = unique.reduce((total, flag) => total + (RISK_SCORE_WEIGHTS[flag] ?? 0), 0);
  if (!Number.isFinite(score) || score <= 0) {
    return 0;
  }
  return Math.min(100, Math.round(score));
};

const requiresStepUp = (flags: string[], riskScore?: number): boolean => {
  const score = typeof riskScore === "number" ? riskScore : scoreLaunchRisk(flags);
  return flags.includes(VPN_RISK_FLAG) || score >= STEP_UP_SCORE_THRESHOLD;
};

export const evaluateLaunchGate = (
  input: LaunchGateInput,
  config: LaunchGateConfig = launchGateConfig
): LaunchGateDecision => {
  const reasonCodes: string[] = [];
  const riskFlags: string[] = [];
  const pilotRegionName = config.pilotRegionName;

  const lat = typeof input.lat === "number" && Number.isFinite(input.lat) ? input.lat : null;
  const lng = typeof input.lng === "number" && Number.isFinite(input.lng) ? input.lng : null;
  const accuracy =
    typeof input.accuracyMeters === "number" && Number.isFinite(input.accuracyMeters)
      ? input.accuracyMeters
      : null;
  const hasAccurateGps = lat != null && lng != null && (accuracy == null || accuracy <= config.maxGpsAccuracyMeters);
  const hasGps = lat != null && lng != null;
  const lowAccuracyGps = hasGps && !hasAccurateGps;

  let mode: LaunchMode | null = null;

  if (hasAccurateGps && lat != null && lng != null) {
    const inPilot = isInPilotRadius(lat, lng, config);
    mode = inPilot ? "IN_PILOT" : "OUT_OF_PILOT";
    reasonCodes.push(inPilot ? "GPS_IN_PILOT" : "GPS_OUT_OF_PILOT");
  } else if (hasGps) {
    riskFlags.push("LOW_ACCURACY_GPS");
    reasonCodes.push("LOW_ACCURACY_GPS");
  }

  const ipGeo = input.ipGeo ?? null;
  const ipCountry = ipGeo?.country ? ipGeo.country.toUpperCase() : null;
  const isIpUs = ipCountry ? config.allowedCountryCodes.includes(ipCountry) : null;

  let ipDistance: number | null = null;
  if (hasAccurateGps && lat != null && lng != null) {
    ipDistance = computeIpDistance(ipGeo, lat, lng);
    if (ipCountry && isIpUs === false) {
      riskFlags.push("IP_NON_US", "GPS_IP_MISMATCH");
      reasonCodes.push("IP_OUTSIDE_US", "GPS_IP_MISMATCH");
    } else if (ipDistance != null && ipDistance > config.geoMismatchThresholdMiles) {
      riskFlags.push("GPS_IP_MISMATCH");
      reasonCodes.push("GPS_IP_MISMATCH");
    }
  }
  const vpnLikely =
    hasAccurateGps &&
    ((ipCountry && isIpUs === false) ||
      (ipDistance != null && ipDistance > config.geoMismatchThresholdMiles));
  if (vpnLikely) {
    riskFlags.push(VPN_RISK_FLAG);
  }

  if (!mode) {
    const zip = normalizeZip(input.zip);
    if (zip) {
      const zipInPilot = isZipInPilot(zip, config);
      mode = zipInPilot ? "IN_PILOT" : "OUT_OF_PILOT";
      reasonCodes.push(zipInPilot ? "ZIP_IN_PILOT_COARSE" : "ZIP_OUT_OF_PILOT_COARSE");
    } else if (!hasGps) {
      reasonCodes.push("NO_GEO_PERMISSION");
    }
  }

  if (!mode) {
    if (lowAccuracyGps) {
      mode = "UNKNOWN";
      reasonCodes.push("LOW_ACCURACY_GPS");
    } else if (ipCountry && isIpUs === false) {
      mode = "OUT_OF_PILOT";
      reasonCodes.push("IP_OUTSIDE_US");
      riskFlags.push("IP_NON_US");
    } else if (ipGeo?.latitude != null && ipGeo.longitude != null) {
      const inPilot = isInPilotRadius(ipGeo.latitude, ipGeo.longitude, config);
      if (inPilot) {
        mode = "IN_PILOT";
        reasonCodes.push("IP_IN_PILOT_COARSE");
      } else {
        mode = "UNKNOWN";
        reasonCodes.push("IP_OUT_OF_PILOT_COARSE");
      }
    } else {
      mode = "UNKNOWN";
      reasonCodes.push("IP_GEO_MISSING");
    }
  }

  const allowed = mode === "IN_PILOT";
  const recommendedNextStep = allowed ? "CONTINUE" : mode === "OUT_OF_PILOT" ? "JOIN_WAITLIST" : "REQUEST_GEO";
  const normalizedRiskFlags = Array.from(new Set(riskFlags));
  const riskScore = scoreLaunchRisk(normalizedRiskFlags);
  const stepUpRequired = allowed && requiresStepUp(normalizedRiskFlags, riskScore);
  const recommendedAction = allowed ? (stepUpRequired ? "ALLOW_STEP_UP" : "ALLOW") : "WAITLIST";

  return {
    allowed,
    mode,
    pilotRegionName,
    reasonCodes: Array.from(new Set(reasonCodes)),
    riskFlags: normalizedRiskFlags,
    vpnLikely: normalizedRiskFlags.includes(VPN_RISK_FLAG),
    riskScore,
    recommendedAction,
    recommendedNextStep
  };
};
