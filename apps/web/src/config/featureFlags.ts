const TRUTHY = new Set(["1", "true", "yes", "on"]);
const FALSY = new Set(["0", "false", "no", "off"]);

export const FEATURE_EMAIL_PREFERENCES_ENABLED = readBooleanEnv("VITE_FEATURE_EMAIL_PREFERENCES_ENABLED", false);

function readBooleanEnv(key: string, defaultValue: boolean): boolean {
  if (typeof import.meta === "undefined" || typeof (import.meta as any).env === "undefined") {
    return defaultValue;
  }
  const raw = (import.meta as any).env[key];
  if (typeof raw !== "string") {
    return defaultValue;
  }
  const normalized = raw.trim().toLowerCase();
  if (!normalized) {
    return defaultValue;
  }
  if (TRUTHY.has(normalized)) {
    return true;
  }
  if (FALSY.has(normalized)) {
    return false;
  }
  return defaultValue;
}

export const FEATURE_RCFA_ENABLED = readBooleanEnv("VITE_FEATURE_RCFA_ENABLED", true);
export const FEATURE_RCFA_MATCH_RANKING_ENABLED = readBooleanEnv(
  "VITE_FEATURE_RCFA_MATCH_RANKING_ENABLED",
  false,
);
export const FEATURE_RCFA_EXPLANATIONS_ENABLED = readBooleanEnv(
  "VITE_FEATURE_RCFA_EXPLANATIONS_ENABLED",
  true,
);
