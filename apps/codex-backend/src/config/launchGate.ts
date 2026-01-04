// file: src/config/launchGate.ts
type LaunchGateConfig = {
  allowedCountryCodes: string[];
  pilotRegionName: string;
  pilotCenterLat: number;
  pilotCenterLng: number;
  pilotRadiusMiles: number;
  geoMismatchThresholdMiles: number;
  maxGpsAccuracyMeters: number;
  zipPrefixesInPilot: string[];
};

const parseNumber = (value: string | undefined, fallback: number): number => {
  if (!value) return fallback;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const parseList = (value: string | undefined): string[] => {
  if (!value) return [];
  return value
    .split(',')
    .map((entry) => entry.trim().toUpperCase())
    .filter((entry) => entry.length > 0);
};

export const launchGateConfig: LaunchGateConfig = {
  allowedCountryCodes: parseList(process.env.ALLOWED_COUNTRY_CODES ?? 'US'),
  pilotRegionName: (process.env.PILOT_REGION_NAME ?? 'Dallas-Fort Worth').trim(),
  pilotCenterLat: parseNumber(process.env.PILOT_CENTER_LAT, 32.7767),
  pilotCenterLng: parseNumber(process.env.PILOT_CENTER_LNG, -96.797),
  pilotRadiusMiles: parseNumber(process.env.PILOT_RADIUS_MILES, 40),
  geoMismatchThresholdMiles: parseNumber(process.env.GEO_MISMATCH_THRESHOLD_MILES, 100),
  maxGpsAccuracyMeters: parseNumber(process.env.GEO_MAX_ACCURACY_METERS, 5000),
  zipPrefixesInPilot: parseList(
    process.env.PILOT_ZIP_PREFIXES ?? '750,751,752,753,754,760,761,762,763,764,765'
  )
};

export type { LaunchGateConfig };
