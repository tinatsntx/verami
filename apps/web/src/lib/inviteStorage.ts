const STORAGE_KEY = "verami:invite-token";

const normalizeToken = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
};

export const readInviteToken = (): string | null => {
  if (typeof window === "undefined") return null;
  return normalizeToken(window.localStorage.getItem(STORAGE_KEY));
};

export const writeInviteToken = (token: string): void => {
  if (typeof window === "undefined") return;
  const normalized = normalizeToken(token);
  if (!normalized) return;
  window.localStorage.setItem(STORAGE_KEY, normalized);
};

export const clearInviteToken = (): void => {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_KEY);
};

export const hasInviteToken = (): boolean => {
  return Boolean(readInviteToken());
};
