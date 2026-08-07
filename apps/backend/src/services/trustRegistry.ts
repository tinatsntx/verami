import { chemistryEnabled, chemistryMode } from "./chemistry";
import { getFaceCheckMode } from "./faceCheck";
import { idAgeCheckFallbackEnabled } from "./idAgeCheck";
import { selfieAgeGateEnabled } from "./selfieAgeGate";

type RuntimeEnv = NodeJS.ProcessEnv;

export type TrustFeatureMode =
  | "vendor_backed"
  | "manual_review_only"
  | "disabled"
  | "internal_eval_only";

export type TrustFeatureKey =
  | "phone_verification"
  | "selfie_review"
  | "selfie_age_gate"
  | "id_age_check"
  | "face_check"
  | "chemistry"
  | "credential_claims"
  | "launch_gate";

export type TrustFeatureStatus = {
  key: TrustFeatureKey;
  label: string;
  mode: TrustFeatureMode;
  providerConfigured: boolean;
  providerName: string | null;
  serviceActive: boolean;
  memberClaim: string;
  memberVisible: boolean;
  health: "healthy" | "degraded" | "disabled";
  disabledReason: string | null;
  lastHealthCheckAt: string;
};

export type BaselineSelfieIntakePolicy = {
  enabled: boolean;
  mode: TrustFeatureMode;
  requiredForIntake: boolean;
  memberClaim: string;
};

export type TrustRegistryIssue = {
  code: string;
  message: string;
};

type FeatureDefinition = {
  key: TrustFeatureKey;
  label: string;
  modeEnvKey: string;
  inferMode: (env: RuntimeEnv) => TrustFeatureMode;
  providerConfigured: (env: RuntimeEnv) => boolean;
  providerName: (env: RuntimeEnv) => string | null;
  serviceActive: (env: RuntimeEnv) => boolean;
  memberVisible: boolean;
  claimForMode: Record<TrustFeatureMode, string>;
  allowedModes: readonly TrustFeatureMode[];
  disabledReason: (env: RuntimeEnv, mode: TrustFeatureMode, providerConfigured: boolean) => string | null;
};

const TRUSTY_VALUES = new Set(["1", "true", "yes", "on"]);

function readEnv(env: RuntimeEnv, key: string): string | null {
  const value = env[key];
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function envEnabled(env: RuntimeEnv, key: string): boolean {
  const value = readEnv(env, key);
  return value ? TRUSTY_VALUES.has(value.toLowerCase()) : false;
}

function isProduction(env: RuntimeEnv): boolean {
  return (readEnv(env, "NODE_ENV") ?? "development").toLowerCase() === "production";
}

function parseTrustMode(value: string | null): TrustFeatureMode | null {
  if (!value) {
    return null;
  }
  switch (value.trim().toLowerCase()) {
    case "vendor_backed":
      return "vendor_backed";
    case "manual_review_only":
      return "manual_review_only";
    case "disabled":
      return "disabled";
    case "internal_eval_only":
      return "internal_eval_only";
    default:
      return null;
  }
}

function twilioConfigured(env: RuntimeEnv): boolean {
  const provider = (readEnv(env, "PHONE_VERIFICATION_PROVIDER") ?? "").toLowerCase();
  if (provider === "twilio") {
    return Boolean(
      readEnv(env, "TWILIO_ACCOUNT_SID") &&
        readEnv(env, "TWILIO_AUTH_TOKEN") &&
        readEnv(env, "TWILIO_VERIFY_SERVICE_SID"),
    );
  }
  return Boolean(
    readEnv(env, "TWILIO_ACCOUNT_SID") &&
      readEnv(env, "TWILIO_AUTH_TOKEN") &&
      readEnv(env, "TWILIO_VERIFY_SERVICE_SID"),
  );
}

function currentFaceCheckMode(env: RuntimeEnv): ReturnType<typeof getFaceCheckMode> {
  const explicitEnabled = readEnv(env, "FACE_CHECK_ENABLED");
  if (explicitEnabled && !envEnabled(env, "FACE_CHECK_ENABLED")) {
    return "off";
  }
  const raw = (readEnv(env, "FACE_CHECK_MODE") ?? "").trim().toLowerCase();
  if (raw === "required_for_matching") return "required_for_matching";
  if (raw === "required_for_messaging") return "required_for_messaging";
  if (raw === "optional") return "optional";
  return "off";
}

function currentChemistryMode(env: RuntimeEnv): ReturnType<typeof chemistryMode> {
  const explicitEnabled = readEnv(env, "CHEMISTRY_ENABLED");
  if (explicitEnabled && !envEnabled(env, "CHEMISTRY_ENABLED")) {
    return "off";
  }
  return (readEnv(env, "CHEMISTRY_MODE") ?? "").trim().toLowerCase() === "on" ? "on" : "off";
}

const featureDefinitions: FeatureDefinition[] = [
  {
    key: "phone_verification",
    label: "Phone verification",
    modeEnvKey: "TRUST_MODE_PHONE_VERIFICATION",
    inferMode: (env) => (twilioConfigured(env) ? "vendor_backed" : "disabled"),
    providerConfigured: (env) => twilioConfigured(env),
    providerName: (env) => (twilioConfigured(env) ? "twilio_verify" : "mock_phone_verification"),
    serviceActive: (env) => {
      const provider = (readEnv(env, "PHONE_VERIFICATION_PROVIDER") ?? "").toLowerCase();
      return provider === "twilio" || provider === "mock" || twilioConfigured(env);
    },
    memberVisible: true,
    claimForMode: {
      vendor_backed: "Phone is confirmed with a one-time verification code.",
      manual_review_only: "Phone confirmation may require manual support review.",
      disabled: "Phone confirmation is unavailable in this environment.",
      internal_eval_only: "Phone confirmation is being evaluated and is not a member-facing guarantee.",
    },
    allowedModes: ["vendor_backed", "manual_review_only", "disabled", "internal_eval_only"],
    disabledReason: (_env, mode, providerConfigured) => {
      if (mode === "disabled") {
        return "Phone verification is not enabled for members.";
      }
      if (mode === "vendor_backed" && !providerConfigured) {
        return "Twilio Verify is not fully configured.";
      }
      return null;
    },
  },
  {
    key: "selfie_review",
    label: "Selfie review",
    modeEnvKey: "TRUST_MODE_SELFIE_REVIEW",
    inferMode: () => "manual_review_only",
    providerConfigured: () => true,
    providerName: () => "internal_manual_review",
    serviceActive: () => true,
    memberVisible: true,
    claimForMode: {
      vendor_backed: "Selfie review is automated and vendor-backed.",
      manual_review_only: "Photo review may include a human check before trust features unlock.",
      disabled: "Photo review is unavailable in this environment.",
      internal_eval_only: "Photo review signals are internal-only and not presented as an automated guarantee.",
    },
    allowedModes: ["manual_review_only", "disabled", "internal_eval_only"],
    disabledReason: (_env, mode) => (mode === "disabled" ? "Selfie review is disabled." : null),
  },
  {
    key: "selfie_age_gate",
    label: "Selfie age gate",
    modeEnvKey: "TRUST_MODE_SELFIE_AGE_GATE",
    inferMode: (env) => (envEnabled(env, "SELFIE_AGE_GATE_ENABLED") || envEnabled(env, "ENABLE_SELFIE_AGE_GATE") ? "internal_eval_only" : "disabled"),
    providerConfigured: (env) => envEnabled(env, "SELFIE_AGE_GATE_ENABLED") || envEnabled(env, "ENABLE_SELFIE_AGE_GATE"),
    providerName: () => "stub_quality_heuristic_v1",
    serviceActive: (env) => envEnabled(env, "SELFIE_AGE_GATE_ENABLED") || envEnabled(env, "ENABLE_SELFIE_AGE_GATE"),
    memberVisible: false,
    claimForMode: {
      vendor_backed: "Selfie age gate is vendor-backed.",
      manual_review_only: "Selfie capture may be manually reviewed to decide whether an 18+ follow-up is needed.",
      disabled: "Selfie age gate is disabled.",
      internal_eval_only: "Selfie capture quality may trigger an additional 18+ review, but it is not an automated guarantee.",
    },
    allowedModes: ["manual_review_only", "disabled", "internal_eval_only"],
    disabledReason: (_env, mode, providerConfigured) => {
      if (mode === "disabled") {
        return "Selfie age gate is disabled.";
      }
      if (!providerConfigured) {
        return "Selfie age gate heuristics are not enabled.";
      }
      return null;
    },
  },
  {
    key: "id_age_check",
    label: "ID / 18+ check",
    modeEnvKey: "TRUST_MODE_ID_AGE_CHECK",
    inferMode: (env) => (envEnabled(env, "ID_AGE_CHECK_ENABLED") || envEnabled(env, "ENABLE_ID_AGE_CHECK_FALLBACK") ? "manual_review_only" : "disabled"),
    providerConfigured: (env) => envEnabled(env, "ID_AGE_CHECK_ENABLED") || envEnabled(env, "ENABLE_ID_AGE_CHECK_FALLBACK"),
    providerName: () => "stub_id_age_check_v1",
    serviceActive: (env) => envEnabled(env, "ID_AGE_CHECK_ENABLED") || envEnabled(env, "ENABLE_ID_AGE_CHECK_FALLBACK"),
    memberVisible: true,
    claimForMode: {
      vendor_backed: "18+ checks are handled by a production identity vendor.",
      manual_review_only: "18+ checks may require manual review or additional documentation.",
      disabled: "18+ document checks are unavailable right now.",
      internal_eval_only: "18+ checks are in evaluation and are not used as an automated guarantee.",
    },
    allowedModes: ["manual_review_only", "disabled", "internal_eval_only"],
    disabledReason: (_env, mode, providerConfigured) => {
      if (mode === "disabled") {
        return "ID / 18+ checks are disabled.";
      }
      if (!providerConfigured) {
        return "The fallback 18+ flow is not enabled.";
      }
      return null;
    },
  },
  {
    key: "face_check",
    label: "Face check / duplicate review",
    modeEnvKey: "TRUST_MODE_FACE_CHECK",
    inferMode: (env) => (currentFaceCheckMode(env) === "off" ? "disabled" : "manual_review_only"),
    providerConfigured: (env) => currentFaceCheckMode(env) !== "off",
    providerName: () => "internal_facecheck_heuristic_v1",
    serviceActive: (env) => currentFaceCheckMode(env) !== "off",
    memberVisible: true,
    claimForMode: {
      vendor_backed: "Face checks are vendor-backed and automated.",
      manual_review_only: "Face checks can support re-verification or duplicate review and may require ops review.",
      disabled: "Face checks are disabled.",
      internal_eval_only: "Face checks are internal evaluation tools and are not a member-facing guarantee.",
    },
    allowedModes: ["manual_review_only", "disabled", "internal_eval_only"],
    disabledReason: (_env, mode, providerConfigured) => {
      if (mode === "disabled") {
        return "Face check is disabled.";
      }
      if (!providerConfigured) {
        return "Face check capture is not enabled.";
      }
      return null;
    },
  },
  {
    key: "chemistry",
    label: "Chemistry signals",
    modeEnvKey: "TRUST_MODE_CHEMISTRY",
    inferMode: (env) => (currentChemistryMode(env) === "on" || envEnabled(env, "FEATURE_CHEMISTRY_V2_ENABLED") ? "internal_eval_only" : "disabled"),
    providerConfigured: (env) => currentChemistryMode(env) === "on" || envEnabled(env, "FEATURE_CHEMISTRY_V2_ENABLED"),
    providerName: () => "internal_chemistry_model_v2",
    serviceActive: (env) => currentChemistryMode(env) === "on" || envEnabled(env, "FEATURE_CHEMISTRY_V2_ENABLED"),
    memberVisible: true,
    claimForMode: {
      vendor_backed: "Chemistry signals are precise automated compatibility guarantees.",
      manual_review_only: "Chemistry signals are reviewed manually before use.",
      disabled: "Chemistry insights are turned off.",
      internal_eval_only: "Chemistry cues are experimental profile signals and not a verification result.",
    },
    allowedModes: ["disabled", "internal_eval_only"],
    disabledReason: (_env, mode, providerConfigured) => {
      if (mode === "disabled") {
        return "Chemistry is disabled.";
      }
      if (!providerConfigured) {
        return "Chemistry processing is not enabled.";
      }
      return null;
    },
  },
  {
    key: "credential_claims",
    label: "Credential claims",
    modeEnvKey: "TRUST_MODE_CREDENTIAL_CLAIMS",
    inferMode: () => "manual_review_only",
    providerConfigured: () => true,
    providerName: () => "manual_claim_review",
    serviceActive: () => true,
    memberVisible: true,
    claimForMode: {
      vendor_backed: "Credential claims are verified automatically.",
      manual_review_only: "Professional or identity claims may be reviewed manually before they are shown.",
      disabled: "Credential claims are disabled.",
      internal_eval_only: "Credential claim checks are internal-only.",
    },
    allowedModes: ["manual_review_only", "disabled", "internal_eval_only"],
    disabledReason: (_env, mode) => (mode === "disabled" ? "Credential claims are disabled." : null),
  },
  {
    key: "launch_gate",
    label: "Launch gate / region controls",
    modeEnvKey: "TRUST_MODE_LAUNCH_GATE",
    inferMode: () => "internal_eval_only",
    providerConfigured: () => true,
    providerName: () => "internal_launch_policy",
    serviceActive: () => true,
    memberVisible: true,
    claimForMode: {
      vendor_backed: "Launch access is vendor-backed.",
      manual_review_only: "Launch access may be manually approved by operations.",
      disabled: "Launch controls are disabled.",
      internal_eval_only: "Launch access is controlled by pilot region, invite, and ops policy checks.",
    },
    allowedModes: ["manual_review_only", "disabled", "internal_eval_only"],
    disabledReason: (_env, mode) => (mode === "disabled" ? "Launch controls are disabled." : null),
  },
];

function resolveFeatureMode(definition: FeatureDefinition, env: RuntimeEnv): { mode: TrustFeatureMode; missingExplicitConfig: boolean } {
  const parsed = parseTrustMode(readEnv(env, definition.modeEnvKey));
  if (parsed) {
    return { mode: parsed, missingExplicitConfig: false };
  }
  if (isProduction(env)) {
    return { mode: "disabled", missingExplicitConfig: true };
  }
  return { mode: definition.inferMode(env), missingExplicitConfig: false };
}

export function getTrustFeatureStatuses(env: RuntimeEnv = process.env, now = new Date()): TrustFeatureStatus[] {
  const checkedAt = now.toISOString();
  return featureDefinitions.map((definition) => {
    const { mode, missingExplicitConfig } = resolveFeatureMode(definition, env);
    const providerConfigured = definition.providerConfigured(env);
    const disabledReason =
      missingExplicitConfig && isProduction(env)
        ? `${definition.modeEnvKey} must be set explicitly in production.`
        : definition.disabledReason(env, mode, providerConfigured);
    const health =
      mode === "disabled"
        ? "disabled"
        : providerConfigured || mode === "manual_review_only"
          ? "healthy"
          : "degraded";

    return {
      key: definition.key,
      label: definition.label,
      mode,
      providerConfigured,
      providerName: definition.providerName(env),
      serviceActive: definition.serviceActive(env),
      memberClaim: definition.claimForMode[mode],
      memberVisible: definition.memberVisible,
      health,
      disabledReason,
      lastHealthCheckAt: checkedAt,
    };
  });
}

export function collectTrustRegistryIssues(env: RuntimeEnv = process.env): TrustRegistryIssue[] {
  const issues: TrustRegistryIssue[] = [];

  for (const definition of featureDefinitions) {
    const parsedMode = parseTrustMode(readEnv(env, definition.modeEnvKey));
    const providerConfigured = definition.providerConfigured(env);
    const serviceActive = definition.serviceActive(env);
    const resolved = resolveFeatureMode(definition, env);

    if (isProduction(env) && !parsedMode) {
      issues.push({
        code: `${definition.modeEnvKey}_MISSING`,
        message: `${definition.modeEnvKey} must be set explicitly in production for ${definition.label.toLowerCase()}.`,
      });
    }

    if (parsedMode && !definition.allowedModes.includes(parsedMode)) {
      issues.push({
        code: `${definition.modeEnvKey}_INVALID`,
        message: `${definition.modeEnvKey}=${parsedMode} is not allowed for ${definition.label.toLowerCase()}.`,
      });
    }

    if (resolved.mode === "vendor_backed" && !providerConfigured) {
      issues.push({
        code: `${definition.modeEnvKey}_PROVIDER_MISSING`,
        message: `${definition.label} is set to vendor_backed but the required provider is not configured.`,
      });
    }

    if (resolved.mode === "disabled" && serviceActive) {
      issues.push({
        code: `${definition.modeEnvKey}_DISABLED_MISMATCH`,
        message: `${definition.label} has runtime paths enabled while ${definition.modeEnvKey}=disabled.`,
      });
    }

    if (
      ["selfie_age_gate", "id_age_check", "face_check", "chemistry"].includes(definition.key) &&
      resolved.mode === "vendor_backed"
    ) {
      issues.push({
        code: `${definition.modeEnvKey}_STUB_INVALID`,
        message: `${definition.label} cannot run as vendor_backed with the current internal or stub implementation.`,
      });
    }
  }

  return issues;
}

export function trustFeatureStatusByKey(
  env: RuntimeEnv = process.env,
  now = new Date(),
): Record<TrustFeatureKey, TrustFeatureStatus> {
  return getTrustFeatureStatuses(env, now).reduce(
    (accumulator, status) => {
      accumulator[status.key] = status;
      return accumulator;
    },
    {} as Record<TrustFeatureKey, TrustFeatureStatus>,
  );
}

export function getBaselineSelfieIntakePolicy(
  env: RuntimeEnv = process.env,
  now = new Date(),
): BaselineSelfieIntakePolicy {
  const status = trustFeatureStatusByKey(env, now).selfie_review;
  const enabled = status.serviceActive && status.mode !== "disabled";
  const requiredForIntake =
    enabled && (status.mode === "manual_review_only" || status.mode === "vendor_backed");

  return {
    enabled,
    mode: status.mode,
    requiredForIntake,
    memberClaim: status.memberClaim,
  };
}

export const trustFeatureRegistrySnapshot = () => getTrustFeatureStatuses(process.env);

export const trustFeatureModesForDebug = {
  chemistryEnabled,
  chemistryMode,
  getFaceCheckMode,
  idAgeCheckFallbackEnabled,
  selfieAgeGateEnabled,
};
