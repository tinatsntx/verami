export type LaunchRiskFlagRecord = {
  flag: string;
  detectedAt: string;
};

export const VPN_RISK_FLAG = "VPN_PROXY_LIKELY";

const STEP_UP_SCORE_THRESHOLD = 60;
const RISK_SCORE_WEIGHTS: Record<string, number> = {
  [VPN_RISK_FLAG]: 70,
  "GPS_IP_MISMATCH": 40,
  "IP_NON_US": 30,
  "LOW_ACCURACY_GPS": 10,
};

const normalizeFlagValue = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const extractFlagsFromArray = (entries: unknown[]): string[] => {
  const flags: string[] = [];
  entries.forEach((entry) => {
    const direct = normalizeFlagValue(entry);
    if (direct) {
      flags.push(direct);
      return;
    }
    if (entry && typeof entry === "object") {
      const record = entry as { flag?: unknown };
      const flag = normalizeFlagValue(record.flag);
      if (flag) {
        flags.push(flag);
      }
    }
  });
  return flags;
};

const uniqueFlags = (values: string[]) => Array.from(new Set(values));

export const normalizeRiskFlags = (value: unknown): string[] => {
  if (!value) {
    return [];
  }
  if (Array.isArray(value)) {
    return uniqueFlags(extractFlagsFromArray(value));
  }
  if (typeof value === "object") {
    const record = value as { flags?: unknown };
    if (Array.isArray(record.flags)) {
      return uniqueFlags(extractFlagsFromArray(record.flags));
    }
  }
  return [];
};

export const buildRiskFlagRecords = (
  flags: string[],
  detectedAt: Date = new Date(),
): LaunchRiskFlagRecord[] => {
  const timestamp = detectedAt.toISOString();
  return uniqueFlags(flags)
    .filter((flag) => flag.length > 0)
    .map((flag) => ({ flag, detectedAt: timestamp }));
};

export const scoreLaunchRisk = (flags: string[]): number => {
  const unique = uniqueFlags(flags);
  const score = unique.reduce((total, flag) => total + (RISK_SCORE_WEIGHTS[flag] ?? 0), 0);
  if (!Number.isFinite(score) || score <= 0) {
    return 0;
  }
  return Math.min(100, Math.round(score));
};

export const isVpnLikely = (flags: string[]): boolean => {
  return normalizeRiskFlags(flags).includes(VPN_RISK_FLAG);
};

export const requiresStepUp = (flags: string[], riskScore?: number): boolean => {
  const normalized = normalizeRiskFlags(flags);
  const score = typeof riskScore === "number" ? riskScore : scoreLaunchRisk(normalized);
  return normalized.includes(VPN_RISK_FLAG) || score >= STEP_UP_SCORE_THRESHOLD;
};
export type LaunchRiskFlagRecord = {
  flag: string;
  detectedAt: string;
};

export const VPN_RISK_FLAG = "VPN_PROXY_LIKELY";

const STEP_UP_SCORE_THRESHOLD = 60;
const RISK_SCORE_WEIGHTS: Record<string, number> = {
  [VPN_RISK_FLAG]: 70,
  GPS_IP_MISMATCH: 40,
  IP_NON_US: 30,
  LOW_ACCURACY_GPS: 10,
};

const normalizeFlagValue = (value: unknown): string | null => {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

const extractFlagsFromArray = (entries: unknown[]): string[] => {
  const flags: string[] = [];
  entries.forEach((entry) => {
    const direct = normalizeFlagValue(entry);
    if (direct) {
      flags.push(direct);
      return;
    }
    if (entry && typeof entry === "object") {
      const record = entry as { flag?: unknown };
      const flag = normalizeFlagValue(record.flag);
      if (flag) {
        flags.push(flag);
      }
    }
  });
  return flags;
};

const uniqueFlags = (values: string[]) => Array.from(new Set(values));

export const normalizeRiskFlags = (value: unknown): string[] => {
  if (!value) {
    return [];
  }
  if (Array.isArray(value)) {
    return uniqueFlags(extractFlagsFromArray(value));
  }
  if (typeof value === "object") {
    const record = value as { flags?: unknown };
    if (Array.isArray(record.flags)) {
      return uniqueFlags(extractFlagsFromArray(record.flags));
    }
  }
  return [];
};

export const buildRiskFlagRecords = (
  flags: string[],
  detectedAt: Date = new Date(),
): LaunchRiskFlagRecord[] => {
  const timestamp = detectedAt.toISOString();
  return uniqueFlags(flags)
    .filter((flag) => flag.length > 0)
    .map((flag) => ({ flag, detectedAt: timestamp }));
};

export const scoreLaunchRisk = (flags: string[]): number => {
  const unique = uniqueFlags(flags);
  const score = unique.reduce((total, flag) => total + (RISK_SCORE_WEIGHTS[flag] ?? 0), 0);
  if (!Number.isFinite(score) || score <= 0) {
    return 0;
  }
  return Math.min(100, Math.round(score));
};

export const isVpnLikely = (flags: string[]): boolean => {
  return normalizeRiskFlags(flags).includes(VPN_RISK_FLAG);
};

export const requiresStepUp = (flags: string[], riskScore?: number): boolean => {
  const normalized = normalizeRiskFlags(flags);
  const score = typeof riskScore === "number" ? riskScore : scoreLaunchRisk(normalized);
  return normalized.includes(VPN_RISK_FLAG) || score >= STEP_UP_SCORE_THRESHOLD;
};
