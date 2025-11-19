import { prisma } from "../lib/prisma";

type SessionCacheEntry = {
  allowed: boolean;
  expiresAt: number;
};

const SESSION_CACHE_TTL_MS = 5_000;
const sessionCache = new Map<string, SessionCacheEntry>();

export async function ensureSessionActive(userId: string) {
  const cached = sessionCache.get(userId);
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    if (!cached.allowed) {
      throw new Error("SESSION_REVOKED");
    }
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { accountStatus: true, sessionRevokedAt: true }
  });
  const allowed = Boolean(user && user.accountStatus === "active" && !user.sessionRevokedAt);
  sessionCache.set(userId, { allowed, expiresAt: now + SESSION_CACHE_TTL_MS });
  if (!allowed) {
    throw new Error("SESSION_REVOKED");
  }
}

export function invalidateSessionCache(userId: string) {
  sessionCache.delete(userId);
}

export function resetSessionCache() {
  sessionCache.clear();
}
