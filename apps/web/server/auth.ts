import Apple from "@auth/core/providers/apple";
import Google from "@auth/core/providers/google";
import type { ExpressAuthConfig } from "@auth/express";
import jwt from "jsonwebtoken";

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

if (!googleClientId || !googleClientSecret) {
  throw new Error("Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET.");
}

const providers: ExpressAuthConfig["providers"] = [
  Google({ clientId: googleClientId, clientSecret: googleClientSecret }),
];

const appleClientId = process.env.APPLE_CLIENT_ID;
const appleClientSecret = process.env.APPLE_CLIENT_SECRET;

if (appleClientId && appleClientSecret) {
  providers.push(Apple({ clientId: appleClientId, clientSecret: appleClientSecret }));
}

const authSecret = process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET;
const backendJwtSecret = process.env.JWT_SECRET ?? process.env.JWT_ACCESS_SECRET;

const createBackendToken = (email?: string | null): string | null => {
  if (!backendJwtSecret) {
    return null;
  }
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!normalizedEmail) {
    return null;
  }
  return jwt.sign({ sub: normalizedEmail, email: normalizedEmail }, backendJwtSecret, { expiresIn: "7d" });
};

export const authConfig: ExpressAuthConfig = {
  providers,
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
};
