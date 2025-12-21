import type { IntakeDraft } from "../schemas/intake";

type StoredIntakeStatus = {
  version: number;
  updatedAt: string;
  progressPercent: number;
  nextStepPath: string;
  isComplete: boolean;
};

type StoredIntakeDraft = {
  version: number;
  updatedAt: string;
  draft: IntakeDraft;
};

const STATUS_VERSION = 1;
const DRAFT_VERSION = 1;
const STATUS_KEY_PREFIX = "verami:intake-status";
const DRAFT_KEY_PREFIX = "verami:intake-draft";

const buildKey = (prefix: string, userId?: string | null, email?: string | null) => {
  const suffix = userId || email || "unknown";
  return `${prefix}:${suffix}`;
};

export function readLocalIntakeStatus(userId?: string | null, email?: string | null): StoredIntakeStatus | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(buildKey(STATUS_KEY_PREFIX, userId, email));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredIntakeStatus;
    if (!parsed || parsed.version !== STATUS_VERSION) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeLocalIntakeStatus(
  status: Omit<StoredIntakeStatus, "version" | "updatedAt">,
  userId?: string | null,
  email?: string | null,
): void {
  if (typeof window === "undefined") return;
  const payload: StoredIntakeStatus = {
    ...status,
    version: STATUS_VERSION,
    updatedAt: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(buildKey(STATUS_KEY_PREFIX, userId, email), JSON.stringify(payload));
  } catch {
    // ignore storage failures
  }
}

export function clearLocalIntakeStatus(userId?: string | null, email?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(buildKey(STATUS_KEY_PREFIX, userId, email));
  } catch {
    // ignore storage failures
  }
}

export function readLocalIntakeDraft(userId?: string | null, email?: string | null): StoredIntakeDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(buildKey(DRAFT_KEY_PREFIX, userId, email));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredIntakeDraft;
    if (!parsed || parsed.version !== DRAFT_VERSION) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeLocalIntakeDraft(
  draft: IntakeDraft,
  userId?: string | null,
  email?: string | null,
): void {
  if (typeof window === "undefined") return;
  const payload: StoredIntakeDraft = {
    version: DRAFT_VERSION,
    updatedAt: new Date().toISOString(),
    draft,
  };
  try {
    window.localStorage.setItem(buildKey(DRAFT_KEY_PREFIX, userId, email), JSON.stringify(payload));
  } catch {
    // ignore storage failures
  }
}

export function clearLocalIntakeDraft(userId?: string | null, email?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(buildKey(DRAFT_KEY_PREFIX, userId, email));
  } catch {
    // ignore storage failures
  }
}
