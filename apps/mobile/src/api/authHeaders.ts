const configuredToken =
  (process.env as any)?.EXPO_PUBLIC_MOBILE_AUTH_TOKEN ||
  (process.env as any)?.EXPO_PUBLIC_DEV_AUTH_TOKEN ||
  "";

export function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = typeof configuredToken === "string" ? configuredToken.trim() : "";
  return token ? { ...extra, Authorization: `Bearer ${token}` } : { ...extra };
}
