import Apple from "@auth/core/providers/apple";
import Google from "@auth/core/providers/google";
import type { ExpressAuthConfig } from "@auth/express";
import jwt from "jsonwebtoken";

import { resolveAppleProviderCredentials } from "./appleClientSecret.js";

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
const devAuthEnabled = process.env.NODE_ENV !== "production" && process.env.DEV_AUTH_ENABLED === "true";

if ((!googleClientId || !googleClientSecret) && !devAuthEnabled) {
  throw new Error("Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET.");
}

const authSecret =
  process.env.NEXTAUTH_SECRET ??
  process.env.AUTH_SECRET ??
  process.env.JWT_ACCESS_SECRET ??
  process.env.JWT_SECRET;
const backendJwtSecret = process.env.JWT_ACCESS_SECRET ?? process.env.JWT_SECRET;

const createProviders = (): ExpressAuthConfig["providers"] => {
  const providers: ExpressAuthConfig["providers"] =
    googleClientId && googleClientSecret ? [Google({ clientId: googleClientId, clientSecret: googleClientSecret })] : [];
  let appleCredentials: ReturnType<typeof resolveAppleProviderCredentials> = null;

  try {
    appleCredentials = resolveAppleProviderCredentials();
  } catch (error) {
    console.warn("[auth] Apple provider disabled due to incomplete server configuration", {
      reason: error instanceof Error ? error.message : "unknown_error",
    });
  }

  if (appleCredentials) {
    providers.push(
      Apple({
        clientId: appleCredentials.clientId,
        clientSecret: appleCredentials.clientSecret,
      }),
    );
  }

  return providers;
};

export const createBackendToken = (email?: string | null): string | null => {
  if (!backendJwtSecret) {
    return null;
  }
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!normalizedEmail) {
    return null;
  }
  return jwt.sign({ sub: normalizedEmail, email: normalizedEmail }, backendJwtSecret, { expiresIn: "7d" });
};

export const createAuthConfig = (): ExpressAuthConfig => ({
  providers: createProviders(),
  secret: authSecret,
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  useSecureCookies: process.env.NODE_ENV === "production",
  trustHost: true,
  callbacks: {
    jwt({ token, profile, user }) {
      if (profile?.email && !token.email) {
        token.email = profile.email;
      }
      if (user?.email && !token.email) {
        token.email = user.email;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user && token.sub) {
        (session.user as { id?: string }).id = token.sub;
      }
      if (session.user && token.email) {
        session.user.email = token.email;
      }
      const backendToken = createBackendToken(token.email ?? session.user?.email ?? null);
      if (backendToken) {
        (session as { backendToken?: string }).backendToken = backendToken;
      }
      return session;
    },
  },
});
