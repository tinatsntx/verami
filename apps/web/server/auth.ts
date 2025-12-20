import Apple from "@auth/core/providers/apple";
import Google from "@auth/core/providers/google";
import type { ExpressAuthConfig } from "@auth/express";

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

export const authConfig: ExpressAuthConfig = {
  providers,
  secret: authSecret,
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  useSecureCookies: process.env.NODE_ENV === "production",
  trustHost: true,
  callbacks: {
    session({ session, token }) {
      if (session.user && token.sub) {
        (session.user as { id?: string }).id = token.sub;
      }
      return session;
    },
  },
};
