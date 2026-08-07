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

const normalizeEmail = (email?: string | null): string | null => {
  if (typeof email !== "string") return null;
  const trimmed = email.trim().toLowerCase();
  return trimmed.length ? trimmed : null;
};

const trimEmail = (email?: string | null): string | null => {
  if (typeof email !== "string") return null;
  const trimmed = email.trim();
  return trimmed.length ? trimmed : null;
};

const buildKey = (prefix: string, suffix?: string | null) => {
  const normalized = typeof suffix === "string" ? suffix.trim() : "";
  return `${prefix}:${normalized || "unknown"}`;
};

const resolveReadKeys = (prefix: string, userId?: string | null, email?: string | null): string[] => {
  const keys: string[] = [];
  if (userId) {
    keys.push(buildKey(prefix, userId));
  }
  const normalizedEmail = normalizeEmail(email);
  if (normalizedEmail) {
    keys.push(buildKey(prefix, normalizedEmail));
  }
  const rawEmail = trimEmail(email);
  if (rawEmail && rawEmail !== normalizedEmail) {
    keys.push(buildKey(prefix, rawEmail));
  }
  // Anonymous storage is intentionally isolated. Once an account identifier is
  // known, adopting the shared fallback could attach another person's answers
  // to the signed-in account on a shared browser.
  if (!userId && !normalizedEmail && !rawEmail) {
    keys.push(buildKey(prefix, "unknown"));
  }
  return Array.from(new Set(keys));
};

const resolveWriteKeys = (prefix: string, userId?: string | null, email?: string | null): string[] => {
  const normalizedEmail = normalizeEmail(email);
  const rawEmail = trimEmail(email);
  const primary = buildKey(prefix, userId ?? normalizedEmail ?? rawEmail ?? "unknown");
  const keys = new Set([primary]);
  if (userId && normalizedEmail) {
    keys.add(buildKey(prefix, normalizedEmail));
  }
  return Array.from(keys);
};

export function readLocalIntakeStatus(userId?: string | null, email?: string | null): StoredIntakeStatus | null {
  if (typeof window === "undefined") return null;
  try {
    const keys = resolveReadKeys(STATUS_KEY_PREFIX, userId, email);
    for (const key of keys) {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as StoredIntakeStatus;
      if (!parsed || parsed.version !== STATUS_VERSION) continue;
      if (key !== keys[0]) {
        try {
          window.localStorage.setItem(keys[0], raw);
        } catch {
          // ignore migration failures
        }
      }
      return parsed;
    }
    return null;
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
    const keys = resolveWriteKeys(STATUS_KEY_PREFIX, userId, email);
    const raw = JSON.stringify(payload);
    keys.forEach((key) => window.localStorage.setItem(key, raw));
  } catch {
    // ignore storage failures
  }
}

export function clearLocalIntakeStatus(userId?: string | null, email?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    resolveReadKeys(STATUS_KEY_PREFIX, userId, email).forEach((key) => {
      window.localStorage.removeItem(key);
    });
  } catch {
    // ignore storage failures
  }
}

export function readLocalIntakeDraft(userId?: string | null, email?: string | null): StoredIntakeDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const keys = resolveReadKeys(DRAFT_KEY_PREFIX, userId, email);
    for (const key of keys) {
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as StoredIntakeDraft;
      if (!parsed || parsed.version !== DRAFT_VERSION) continue;
      if (key !== keys[0]) {
        try {
          window.localStorage.setItem(keys[0], raw);
        } catch {
          // ignore migration failures
        }
      }
      return parsed;
    }
    return null;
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
    const keys = resolveWriteKeys(DRAFT_KEY_PREFIX, userId, email);
    const raw = JSON.stringify(payload);
    keys.forEach((key) => window.localStorage.setItem(key, raw));
  } catch {
    // ignore storage failures
  }
}

export function clearLocalIntakeDraft(userId?: string | null, email?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    resolveReadKeys(DRAFT_KEY_PREFIX, userId, email).forEach((key) => {
      window.localStorage.removeItem(key);
    });
  } catch {
    // ignore storage failures
  }
}

export function clearAllLocalIntakeDrafts(): void {
  if (typeof window === "undefined") return;
  try {
    for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(`${DRAFT_KEY_PREFIX}:`)) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // ignore storage failures
  }
}
