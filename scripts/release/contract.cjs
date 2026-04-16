const fs = require("node:fs");
const path = require("node:path");

const { cwd, getCommitSha, normalizeRepoPath, readString } = require("./shared.cjs");

const PHASE_LABEL = "2.10";
const PHASE_NUMBER = "2-10";
const PHASE_SCHEMA_VERSION = "phase_2_10";
const REPO_PROOF_SCHEMA_VERSION = "phase_2_10_repo_proof";
const ATTESTATION_SCHEMA_VERSION = "phase_2_10_attestation";
const HEALTH_CAPTURE_SCHEMA_VERSION = "phase_2_10_health_capture";
const COHORT_EVENT_SCHEMA_VERSION = "phase_2_10_cohort_event";
const DEFAULT_API_URL = "https://duet-concierge.onrender.com";
const DEFAULT_WEB_URL = "https://verami-intake-web-node.onrender.com";
const ACK_LIVE = "live_signoff_acknowledged";
const ACK_DB = "non_production_database_confirmed";
const DEFAULT_SIGNOFF_MAX_AGE_HOURS = 4;
const DEFAULT_REQUIRED_DRILL_MAX_AGE_HOURS = 168;

const MANUAL_CHECK_KEYS = [
  "memberLoginLaunchGate",
  "inviteWaitlistPath",
  "verificationStatusSurface",
  "privacyExport",
  "privacyDeletion",
  "reportToModerationCase",
  "adminOpsVisibility",
  "workerCronHealthVisibility",
  "launchModeAuditTrail",
];

const MANUAL_CHECK_LABELS = {
  memberLoginLaunchGate: "Member login + launch gate",
  inviteWaitlistPath: "Invite and waitlist path",
  verificationStatusSurface: "Verification status surface",
  privacyExport: "Privacy export surface",
  privacyDeletion: "Privacy deletion surface",
  reportToModerationCase: "Report submission -> moderation case creation",
  adminOpsVisibility: "Admin ops visibility",
  workerCronHealthVisibility: "Worker / cron health visibility",
  launchModeAuditTrail: "Launch mode visibility and audit trail",
};

const REQUIRED_DRILL_KEYS = [
  "verification_vendor_outage",
  "report_spike",
  "waitlist_only_mode",
  "worker_cron_stopped",
];

const OPTIONAL_DRILL_KEYS = ["mistaken_invite_flood", "purge_backlog"];

const DRILL_LABELS = {
  verification_vendor_outage: "Verification vendor outage",
  report_spike: "Report spike",
  waitlist_only_mode: "Waitlist-only mode",
  worker_cron_stopped: "Worker / cron stopped",
  mistaken_invite_flood: "Mistaken invite flood",
  purge_backlog: "Purge backlog",
};

const REQUIRED_ENVIRONMENT = [
  "VERAMI_API_URL",
  "VERAMI_WEB_URL",
  "RELEASE_SIGNOFF_ADMIN_TOKEN",
  "RELEASE_SIGNOFF_ENV_LABEL",
  "RELEASE_SIGNOFF_ENV_TAG",
  "RELEASE_SIGNOFF_EXPECTED_LAUNCH_MODE",
  "RELEASE_SIGNOFF_CONFIRM_LIVE",
  "RELEASE_SIGNOFF_CONFIRM_NON_PRODUCTION_DATABASE",
  "DATABASE_URL",
];

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readBoolean(value, fallback = false) {
  return typeof value === "boolean" ? value : fallback;
}

function normalizeUrl(value) {
  const text = readString(value);
  return text ? text.replace(/\/+$/, "") : null;
}

function isIsoDateString(value) {
  const text = readString(value);
  if (!text) {
    return false;
  }
  const parsed = new Date(text);
  return !Number.isNaN(parsed.getTime());
}

function hoursBetween(a, b = new Date().toISOString()) {
  const start = new Date(a);
  const end = new Date(b);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }
  return Number(((end.getTime() - start.getTime()) / (60 * 60 * 1000)).toFixed(2));
}

function looksLikePlaceholder(value) {
  const text = readString(value);
  if (!text) {
    return false;
  }
  return /replace_me|example\.invalid|unknown/i.test(text);
}

function readJsonFile(filePath, label) {
  if (!readString(filePath)) {
    throw new Error(`${label} is required.`);
  }
  const absolutePath = path.isAbsolute(filePath) ? filePath : path.join(cwd, filePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`${label} not found at ${absolutePath}.`);
  }
  try {
    return {
      absolutePath,
      relativePath: normalizeRepoPath(path.relative(cwd, absolutePath)),
      data: JSON.parse(fs.readFileSync(absolutePath, "utf8")),
    };
  } catch {
    throw new Error(`${label} is not valid JSON (${absolutePath}).`);
  }
}

function validateBaseUrl(name, value, failures) {
  const normalized = normalizeUrl(value);
  if (!normalized) {
    failures.push(`${name} is required.`);
    return null;
  }

  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    failures.push(`${name} must be a valid URL.`);
    return normalized;
  }

  if (parsed.protocol !== "https:") {
    failures.push(`${name} must use HTTPS.`);
  }
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)$/i.test(parsed.hostname)) {
    failures.push(`${name} must not point at localhost.`);
  }
  return normalized;
}

function validateSafeDatabaseUrl(databaseUrl, failures, warnings) {
  const text = readString(databaseUrl);
  if (!text) {
    failures.push("DATABASE_URL is required.");
    return;
  }
  if (!/(localhost|127\.0\.0\.1|test|qa|stage|staging|dev|nonprod|sandbox)/i.test(text)) {
    warnings.push("DATABASE_URL does not look obviously non-production.");
  }
}

function defaultManualCheck() {
  return {
    status: "not_run",
    notes: null,
    evidenceLinks: [],
  };
}

function normalizeManualCheck(value) {
  const record = isRecord(value) ? value : {};
  return {
    status: readString(record.status) ?? "not_run",
    notes: readString(record.notes),
    evidenceLinks: Array.isArray(record.evidenceLinks)
      ? record.evidenceLinks.map(readString).filter(Boolean)
      : [],
  };
}

function normalizeAttestationCapture(input, defaults = {}) {
  const wrapper = isRecord(input) ? input : {};
  const attestation = isRecord(wrapper.attestation) ? wrapper.attestation : wrapper;
  const manualChecks = isRecord(wrapper.manualChecks)
    ? wrapper.manualChecks
    : isRecord(attestation.manualChecks)
      ? attestation.manualChecks
      : {};
  const commitSha =
    readString(attestation.commitSha) ??
    readString(wrapper.commitSha) ??
    defaults.commitSha ??
    getCommitSha();

  const normalizedManualChecks = {};
  for (const key of MANUAL_CHECK_KEYS) {
    normalizedManualChecks[key] = normalizeManualCheck(manualChecks[key]);
  }

  return {
    schemaVersion: readString(wrapper.schemaVersion) ?? ATTESTATION_SCHEMA_VERSION,
    environmentLabel: readString(wrapper.environmentLabel) ?? defaults.environmentLabel ?? "unknown",
    environmentTag: readString(wrapper.environmentTag) ?? defaults.environmentTag ?? "unknown",
    recordedAt: readString(wrapper.recordedAt) ?? defaults.recordedAt ?? new Date().toISOString(),
    attestation: {
      operatorName: readString(attestation.operatorName) ?? "unknown",
      operatorRole: readString(attestation.operatorRole),
      approverName: readString(attestation.approverName) ?? "unknown",
      approverRole: readString(attestation.approverRole),
      commitSha,
      apiUrlUsed:
        normalizeUrl(attestation.apiUrlUsed) ?? normalizeUrl(wrapper.apiUrlUsed) ?? defaults.apiUrl ?? DEFAULT_API_URL,
      webUrlUsed:
        normalizeUrl(attestation.webUrlUsed) ?? normalizeUrl(wrapper.webUrlUsed) ?? defaults.webUrl ?? DEFAULT_WEB_URL,
      startedAt: readString(attestation.startedAt) ?? defaults.recordedAt ?? new Date().toISOString(),
      endedAt: readString(attestation.endedAt) ?? defaults.recordedAt ?? new Date().toISOString(),
      correctUrlsConfirmed: readBoolean(attestation.correctUrlsConfirmed),
      correctLaunchModeConfirmed: readBoolean(attestation.correctLaunchModeConfirmed),
      goNoGoCriteriaAcknowledged: readBoolean(attestation.goNoGoCriteriaAcknowledged),
      expectedLaunchMode: readString(attestation.expectedLaunchMode) ?? defaults.expectedLaunchMode ?? "unknown",
      observedLaunchMode: readString(attestation.observedLaunchMode),
      notes: readString(attestation.notes),
      evidenceLinks: Array.isArray(attestation.evidenceLinks)
        ? attestation.evidenceLinks.map(readString).filter(Boolean)
        : [],
    },
    manualChecks: normalizedManualChecks,
  };
}

function validateAttestationCapture(attestationCapture, expectations = {}) {
  const failures = [];
  const warnings = [];
  const attestation = attestationCapture.attestation;
  const maxAgeHours = Number.parseInt(String(expectations.maxAgeHours ?? DEFAULT_SIGNOFF_MAX_AGE_HOURS), 10);

  if (attestationCapture.schemaVersion !== ATTESTATION_SCHEMA_VERSION) {
    warnings.push(
      `Attestation schemaVersion ${attestationCapture.schemaVersion} differs from ${ATTESTATION_SCHEMA_VERSION}.`,
    );
  }
  if (!readString(attestation.operatorName) || attestation.operatorName === "unknown") {
    failures.push("Attestation must include operatorName.");
  }
  if (!readString(attestation.approverName) || attestation.approverName === "unknown") {
    failures.push("Attestation must include approverName.");
  }
  if (looksLikePlaceholder(attestation.operatorName) || looksLikePlaceholder(attestation.approverName)) {
    failures.push("Attestation names must not contain placeholder values.");
  }
  if (!readString(attestation.commitSha)) {
    failures.push("Attestation must include commitSha.");
  } else if (readString(expectations.commitSha) && attestation.commitSha !== expectations.commitSha) {
    failures.push(`Attestation commitSha ${attestation.commitSha} does not match ${expectations.commitSha}.`);
  }
  if (!isIsoDateString(attestation.startedAt)) {
    failures.push("Attestation startedAt must be a valid ISO timestamp.");
  }
  if (!isIsoDateString(attestation.endedAt)) {
    failures.push("Attestation endedAt must be a valid ISO timestamp.");
  }
  const ageHours = hoursBetween(attestationCapture.recordedAt || attestation.endedAt, expectations.nowIso);
  if (ageHours != null && ageHours > maxAgeHours) {
    failures.push(`Attestation is stale (${ageHours}h old, limit ${maxAgeHours}h).`);
  }
  if (new Date(attestation.startedAt).getTime() > new Date(attestation.endedAt).getTime()) {
    failures.push("Attestation startedAt must be before endedAt.");
  }
  if (!attestation.correctUrlsConfirmed) {
    failures.push("Attestation must confirm the correct URLs were used.");
  }
  if (!attestation.correctLaunchModeConfirmed) {
    failures.push("Attestation must confirm the intended launch mode.");
  }
  if (!attestation.goNoGoCriteriaAcknowledged) {
    failures.push("Attestation must acknowledge the go / no-go criteria.");
  }
  if (!readString(attestation.expectedLaunchMode) || attestation.expectedLaunchMode === "unknown") {
    failures.push("Attestation must include expectedLaunchMode.");
  } else if (
    readString(expectations.expectedLaunchMode) &&
    attestation.expectedLaunchMode !== expectations.expectedLaunchMode
  ) {
    failures.push(
      `Attestation expectedLaunchMode ${attestation.expectedLaunchMode} does not match ${expectations.expectedLaunchMode}.`,
    );
  }
  if (
    readString(expectations.environmentLabel) &&
    attestationCapture.environmentLabel !== expectations.environmentLabel
  ) {
    failures.push(
      `Attestation environmentLabel ${attestationCapture.environmentLabel} does not match ${expectations.environmentLabel}.`,
    );
  }
  if (readString(expectations.environmentTag) && attestationCapture.environmentTag !== expectations.environmentTag) {
    failures.push(
      `Attestation environmentTag ${attestationCapture.environmentTag} does not match ${expectations.environmentTag}.`,
    );
  }
  if (!readString(attestation.apiUrlUsed) || !readString(attestation.webUrlUsed)) {
    failures.push("Attestation must include apiUrlUsed and webUrlUsed.");
  }
  const apiUrlUsed = validateBaseUrl("attestation.apiUrlUsed", attestation.apiUrlUsed, failures);
  const webUrlUsed = validateBaseUrl("attestation.webUrlUsed", attestation.webUrlUsed, failures);
  if (readString(expectations.apiUrl) && apiUrlUsed && apiUrlUsed !== expectations.apiUrl) {
    failures.push(`Attestation apiUrlUsed ${apiUrlUsed} does not match ${expectations.apiUrl}.`);
  }
  if (readString(expectations.webUrl) && webUrlUsed && webUrlUsed !== expectations.webUrl) {
    failures.push(`Attestation webUrlUsed ${webUrlUsed} does not match ${expectations.webUrl}.`);
  }
  for (const key of MANUAL_CHECK_KEYS) {
    const item = attestationCapture.manualChecks[key];
    if (!item) {
      failures.push(`manualChecks.${key} is required.`);
      continue;
    }
    if (!["passed", "failed", "skipped", "not_run"].includes(item.status)) {
      failures.push(`manualChecks.${key}.status must be a valid release check status.`);
    }
  }
  return {
    ok: failures.length === 0,
    failures,
    warnings,
  };
}

function normalizeDrillRecord(input, defaults = {}) {
  const record = isRecord(input) ? input : {};
  const recordedAt = readString(record.recordedAt) ?? defaults.recordedAt ?? new Date().toISOString();
  return {
    drillKey: readString(record.drillKey) ?? "unknown",
    status: readString(record.status) ?? "pending",
    environmentLabel: readString(record.environmentLabel) ?? defaults.environmentLabel ?? "unknown",
    environmentTag: readString(record.environmentTag) ?? defaults.environmentTag ?? "unknown",
    commitSha: readString(record.commitSha) ?? defaults.commitSha ?? getCommitSha(),
    operatorName: readString(record.operatorName) ?? "unknown",
    reviewerName: readString(record.reviewerName) ?? "unknown",
    startedAt: readString(record.startedAt) ?? recordedAt,
    completedAt: readString(record.completedAt) ?? recordedAt,
    triggerMethod: readString(record.triggerMethod) ?? "unknown",
    observedState: readString(record.observedState) ?? "unknown",
    actionTaken: readString(record.actionTaken) ?? "unknown",
    recoveryConfirmed: readString(record.recoveryConfirmed) ?? "unknown",
    evidenceLinks: Array.isArray(record.evidenceLinks) ? record.evidenceLinks.map(readString).filter(Boolean) : [],
    followUpNotes: readString(record.followUpNotes),
    recordedAt,
  };
}

function normalizeDrillEvidence(rawValue, defaults = {}) {
  const items = Array.isArray(rawValue) ? rawValue : Array.isArray(rawValue?.items) ? rawValue.items : [];
  return {
    schemaVersion: readString(rawValue?.schemaVersion) ?? `${PHASE_SCHEMA_VERSION}_drills`,
    items: items.map((item) => normalizeDrillRecord(item, defaults)),
  };
}

function validateDrillEvidence(rawValue, expectations = {}) {
  const failures = [];
  const warnings = [];
  const maxAgeHours = Number.parseInt(
    String(expectations.maxAgeHours ?? DEFAULT_REQUIRED_DRILL_MAX_AGE_HOURS),
    10,
  );
  const normalized = normalizeDrillEvidence(rawValue, expectations);
  const allowedKeys = new Set([...REQUIRED_DRILL_KEYS, ...OPTIONAL_DRILL_KEYS]);

  if (!normalized.items.length) {
    failures.push("Drill evidence must include at least one item.");
  }

  for (const drill of normalized.items) {
    if (!allowedKeys.has(drill.drillKey)) {
      failures.push(`Unknown drillKey ${drill.drillKey}.`);
    }
    if (!["completed", "failed", "pending"].includes(drill.status)) {
      failures.push(`Drill ${drill.drillKey} has invalid status ${drill.status}.`);
    }
    if (!readString(drill.commitSha)) {
      failures.push(`Drill ${drill.drillKey} must include commitSha.`);
    } else if (readString(expectations.commitSha) && drill.commitSha !== expectations.commitSha) {
      failures.push(`Drill ${drill.drillKey} commitSha ${drill.commitSha} does not match ${expectations.commitSha}.`);
    }
    if (
      readString(expectations.environmentLabel) &&
      drill.environmentLabel !== expectations.environmentLabel
    ) {
      failures.push(
        `Drill ${drill.drillKey} environmentLabel ${drill.environmentLabel} does not match ${expectations.environmentLabel}.`,
      );
    }
    if (readString(expectations.environmentTag) && drill.environmentTag !== expectations.environmentTag) {
      failures.push(
        `Drill ${drill.drillKey} environmentTag ${drill.environmentTag} does not match ${expectations.environmentTag}.`,
      );
    }
    if (!readString(drill.operatorName) || looksLikePlaceholder(drill.operatorName)) {
      failures.push(`Drill ${drill.drillKey} must include operatorName.`);
    }
    if (!readString(drill.reviewerName) || looksLikePlaceholder(drill.reviewerName)) {
      failures.push(`Drill ${drill.drillKey} must include reviewerName.`);
    }
    if (!isIsoDateString(drill.startedAt) || !isIsoDateString(drill.completedAt) || !isIsoDateString(drill.recordedAt)) {
      failures.push(`Drill ${drill.drillKey} must include valid ISO timestamps.`);
    }
    if (new Date(drill.startedAt).getTime() > new Date(drill.completedAt).getTime()) {
      failures.push(`Drill ${drill.drillKey} startedAt must be before completedAt.`);
    }
    const ageHours = hoursBetween(drill.completedAt || drill.recordedAt, expectations.nowIso);
    if (ageHours != null && ageHours > maxAgeHours) {
      failures.push(`Drill ${drill.drillKey} is stale (${ageHours}h old, limit ${maxAgeHours}h).`);
    }
    if (!readString(drill.triggerMethod) || looksLikePlaceholder(drill.triggerMethod)) {
      failures.push(`Drill ${drill.drillKey} must include triggerMethod.`);
    }
    if (!readString(drill.observedState) || looksLikePlaceholder(drill.observedState)) {
      failures.push(`Drill ${drill.drillKey} must include observedState.`);
    }
    if (!readString(drill.actionTaken) || looksLikePlaceholder(drill.actionTaken)) {
      failures.push(`Drill ${drill.drillKey} must include actionTaken.`);
    }
    if (!readString(drill.recoveryConfirmed) || looksLikePlaceholder(drill.recoveryConfirmed)) {
      failures.push(`Drill ${drill.drillKey} must include recoveryConfirmed.`);
    }
    if (!drill.evidenceLinks.length) {
      failures.push(`Drill ${drill.drillKey} must include at least one evidence link.`);
    }
  }

  for (const requiredKey of REQUIRED_DRILL_KEYS) {
    const drill = normalized.items.find((item) => item.drillKey === requiredKey);
    if (!drill) {
      failures.push(`Required drill ${requiredKey} is missing.`);
      continue;
    }
    if (drill.status !== "completed") {
      failures.push(`Required drill ${requiredKey} must be completed.`);
    }
  }

  if (!readString(normalized.schemaVersion)) {
    warnings.push("Drill evidence does not include schemaVersion.");
  }

  return {
    ok: failures.length === 0,
    failures,
    warnings,
    normalized,
  };
}

function buildChecklist(items) {
  return items.map((item) => `${item.ok ? "[x]" : "[ ]"} ${item.label}`);
}

module.exports = {
  ACK_DB,
  ACK_LIVE,
  ATTESTATION_SCHEMA_VERSION,
  COHORT_EVENT_SCHEMA_VERSION,
  DEFAULT_API_URL,
  DEFAULT_REQUIRED_DRILL_MAX_AGE_HOURS,
  DEFAULT_SIGNOFF_MAX_AGE_HOURS,
  DEFAULT_WEB_URL,
  DRILL_LABELS,
  HEALTH_CAPTURE_SCHEMA_VERSION,
  MANUAL_CHECK_KEYS,
  MANUAL_CHECK_LABELS,
  OPTIONAL_DRILL_KEYS,
  PHASE_LABEL,
  PHASE_NUMBER,
  PHASE_SCHEMA_VERSION,
  REPO_PROOF_SCHEMA_VERSION,
  REQUIRED_DRILL_KEYS,
  REQUIRED_ENVIRONMENT,
  buildChecklist,
  hoursBetween,
  isIsoDateString,
  normalizeAttestationCapture,
  normalizeDrillEvidence,
  normalizeUrl,
  readJsonFile,
  validateAttestationCapture,
  validateBaseUrl,
  validateDrillEvidence,
  validateSafeDatabaseUrl,
};
