import { randomUUID } from "crypto";
import type {
  Adapter,
  AdapterAccount,
  AdapterSession,
  AdapterUser,
  VerificationToken,
} from "@auth/core/adapters";

type StoredUser = AdapterUser;
type StoredAccount = AdapterAccount;
type StoredSession = AdapterSession;
type StoredVerificationToken = VerificationToken;

const normalizeEmail = (value?: string | null): string | null => {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length ? trimmed : null;
};

const accountKey = (provider: string, providerAccountId: string) => `${provider}:${providerAccountId}`;
const tokenKey = (identifier: string, token: string) => `${identifier}:${token}`;

export function createMemoryAdapter(): Adapter {
  const users = new Map<string, StoredUser>();
  const usersByEmail = new Map<string, string>();
  const accounts = new Map<string, StoredAccount>();
  const sessions = new Map<string, StoredSession>();
  const verificationTokens = new Map<string, StoredVerificationToken>();

  return {
    async createUser(user) {
      const id = user.id ?? randomUUID();
      const record: StoredUser = { ...user, id };
      users.set(id, record);
      const email = normalizeEmail(record.email);
      if (email) {
        usersByEmail.set(email, id);
      }
      return record;
    },
    async getUser(id) {
      return users.get(id) ?? null;
    },
    async getUserByEmail(email) {
      const normalized = normalizeEmail(email);
      if (!normalized) return null;
      const userId = usersByEmail.get(normalized);
      if (!userId) return null;
      return users.get(userId) ?? null;
    },
    async getUserByAccount({ provider, providerAccountId }) {
      const account = accounts.get(accountKey(provider, providerAccountId));
      if (!account) return null;
      return users.get(account.userId) ?? null;
    },
    async updateUser(user) {
      const existing = users.get(user.id);
      if (!existing) {
        throw new Error("User not found.");
      }
      const next: StoredUser = { ...existing, ...user };
      users.set(next.id, next);
      const prevEmail = normalizeEmail(existing.email);
      const nextEmail = normalizeEmail(next.email);
      if (prevEmail && prevEmail !== nextEmail) {
        usersByEmail.delete(prevEmail);
      }
      if (nextEmail) {
        usersByEmail.set(nextEmail, next.id);
      }
      return next;
    },
    async deleteUser(userId) {
      const existing = users.get(userId);
      if (existing) {
        const email = normalizeEmail(existing.email);
        if (email) {
          usersByEmail.delete(email);
        }
      }
      users.delete(userId);
      for (const [key, account] of accounts.entries()) {
        if (account.userId === userId) {
          accounts.delete(key);
        }
      }
    },
    async linkAccount(account) {
      accounts.set(accountKey(account.provider, account.providerAccountId), account);
    },
    async unlinkAccount({ provider, providerAccountId }) {
      accounts.delete(accountKey(provider, providerAccountId));
    },
    async createSession(session) {
      sessions.set(session.sessionToken, session);
      return session;
    },
    async getSessionAndUser(sessionToken) {
      const session = sessions.get(sessionToken);
      if (!session) return null;
      const user = users.get(session.userId);
      if (!user) return null;
      return { session, user };
    },
    async updateSession(session) {
      const existing = sessions.get(session.sessionToken);
      if (!existing) return null;
      const next: StoredSession = { ...existing, ...session };
      sessions.set(next.sessionToken, next);
      return next;
    },
    async deleteSession(sessionToken) {
      sessions.delete(sessionToken);
    },
    async createVerificationToken(token) {
      verificationTokens.set(tokenKey(token.identifier, token.token), token);
      return token;
    },
    async useVerificationToken({ identifier, token }) {
      const key = tokenKey(identifier, token);
      const existing = verificationTokens.get(key);
      if (!existing) return null;
      verificationTokens.delete(key);
      if (existing.expires && existing.expires < new Date()) {
        return null;
      }
      return existing;
    },
  };
}
