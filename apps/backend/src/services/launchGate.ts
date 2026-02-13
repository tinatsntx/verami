import { launchGateConfig, type LaunchGateConfig } from "../config/launchGate";
import { VPN_RISK_FLAG, requiresStepUp, scoreLaunchRisk } from "./launchRisk";
import type { IpGeo } from "./ipGeo";

export type LaunchMode = "IN_PILOT" | "OUT_OF_PILOT" | "UNKNOWN";

export type LaunchGateInput = {
  lat?: number | null;
  lng?: number | null;
  accuracyMeters?: number | null;
  zip?: string | null;
  city?: string | null;
  state?: string | null;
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

const inRange = (value: number, min: number, max: number): boolean =>
  Number.isFinite(value) && value >= min && value <= max;

const normalizeCoordinate = (value: unknown): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return value;
};

const normalizeCoordinatePair = (latRaw: unknown, lngRaw: unknown): { lat: number; lng: number } | null => {
  const latCandidate = normalizeCoordinate(latRaw);
  const lngCandidate = normalizeCoordinate(lngRaw);
  if (latCandidate == null || lngCandidate == null) {
    return null;
  }
  if (inRange(latCandidate, -90, 90) && inRange(lngCandidate, -180, 180)) {
    return { lat: latCandidate, lng: lngCandidate };
  }
  if (inRange(latCandidate, -180, 180) && inRange(lngCandidate, -90, 90)) {
    return { lat: lngCandidate, lng: latCandidate };
  }
  return null;
};

const normalizeCity = (city?: string | null): string | null => {
  if (!city) return null;
  const trimmed = city.trim().toLowerCase();
  if (!trimmed.length) return null;
  return trimmed
    .replace(/[\W_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

const isZipInPilot = (zip: string | null, config: LaunchGateConfig): boolean => {
  if (!zip) return false;
  return config.zipPrefixesInPilot.some((prefix) => zip.startsWith(prefix));
};

const isCityInPilot = (city: string, config: LaunchGateConfig): boolean => {
  const normalizedCity = normalizeCity(city);
  if (!normalizedCity) return false;
  const normalizedPilotCities = config.pilotCities
    .map((candidate) => normalizeCity(candidate))
    .filter((candidate): candidate is string => candidate !== null);
  return normalizedPilotCities.some(
    (candidate) => normalizedCity.includes(candidate) || candidate.includes(normalizedCity),
  );
};

const isInPilotRadius = (lat: number, lng: number, config: LaunchGateConfig): boolean => {
  const distance = haversineMiles(lat, lng, config.pilotCenterLat, config.pilotCenterLng);
  return distance <= config.pilotRadiusMiles;
};

const computeIpDistance = (ipGeo: IpGeo | null | undefined, lat: number, lng: number): number | null => {
  if (!ipGeo || ipGeo.latitude == null || ipGeo.longitude == null) return null;
  return haversineMiles(lat, lng, ipGeo.latitude, ipGeo.longitude);
};

export const evaluateLaunchGate = (
  input: LaunchGateInput,
  config: LaunchGateConfig = launchGateConfig,
): LaunchGateDecision => {
  const reasonCodes: string[] = [];
  const riskFlags: string[] = [];
  const pilotRegionName = config.pilotRegionName;

  const normalizedCoords = normalizeCoordinatePair(input.lat, input.lng);
  const lat = normalizedCoords?.lat ?? null;
  const lng = normalizedCoords?.lng ?? null;
  const accuracy =
    typeof input.accuracyMeters === "number" && Number.isFinite(input.accuracyMeters)
      ? input.accuracyMeters
      : null;
  const hasAccurateGps = lat != null && lng != null && (accuracy == null || accuracy <= config.maxGpsAccuracyMeters);
  const hasGps = lat != null && lng != null;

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
    const city = normalizeCity(input.city);
    const zipInPilot = zip ? isZipInPilot(zip, config) : false;
    const cityInPilot = city ? isCityInPilot(city, config) : false;
    if (zipInPilot) {
      reasonCodes.push(zipInPilot ? "ZIP_IN_PILOT_COARSE" : "ZIP_OUT_OF_PILOT_COARSE");
      if (zipInPilot) {
        mode = "IN_PILOT";
      }
    } else if (cityInPilot) {
      mode = cityInPilot ? "IN_PILOT" : "OUT_OF_PILOT";
      reasonCodes.push(cityInPilot ? "CITY_IN_PILOT" : "CITY_OUT_OF_PILOT");
    } else if (city) {
      reasonCodes.push("CITY_OUT_OF_PILOT");
    } else if (!hasGps) {
      reasonCodes.push("NO_GEO_PERMISSION");
    }
  }

  if (mode === "OUT_OF_PILOT" && hasAccurateGps) {
    const zip = normalizeZip(input.zip);
    const city = normalizeCity(input.city);
    const zipInPilot = Boolean(zip ? isZipInPilot(zip, config) : false);
    const cityInPilot = Boolean(city ? isCityInPilot(city, config) : false);
    if (zipInPilot || cityInPilot) {
      mode = "IN_PILOT";
      reasonCodes.push("ZIP_CITY_OVERRIDE_GPS_OUT_OF_PILOT");
      riskFlags.push("GPS_IP_MISMATCH");
    }
  }

  if (!mode) {
    if (ipCountry && isIpUs === false) {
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
    recommendedNextStep,
  };
};
