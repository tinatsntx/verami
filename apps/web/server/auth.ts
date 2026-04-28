import Apple from "@auth/core/providers/apple";
import Email from "@auth/core/providers/email";
import Google from "@auth/core/providers/google";
import type { ExpressAuthConfig } from "@auth/express";
import jwt from "jsonwebtoken";

import { createMemoryAdapter } from "./memoryAdapter.js";

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
const devAuthEnabled = process.env.NODE_ENV !== "production" && process.env.DEV_AUTH_ENABLED === "true";

if ((!googleClientId || !googleClientSecret) && !devAuthEnabled) {
  throw new Error("Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET.");
}

const providers: ExpressAuthConfig["providers"] =
  googleClientId && googleClientSecret ? [Google({ clientId: googleClientId, clientSecret: googleClientSecret })] : [];

const sendgridApiKey = process.env.SENDGRID_API_KEY;
const mailFromName = process.env.MAIL_FROM_NAME ?? "Verami";
const mailFromEmail =
  process.env.MAIL_FROM_EMAIL ??
  process.env.EMAIL_FROM ??
  process.env.MAIL_FROM ??
  process.env.SENDGRID_FROM ??
  process.env.SENDGRID_SINGLE_SENDER ??
  undefined;
const mailFrom =
  mailFromEmail ? (mailFromName ? `${mailFromName} <${mailFromEmail}>` : mailFromEmail) : undefined;
const emailServerUrl = process.env.EMAIL_SERVER_URL ?? process.env.SMTP_URL ?? process.env.SENDGRID_SMTP_URL ?? null;
const emailServerHost = process.env.EMAIL_SERVER_HOST ?? process.env.SENDGRID_SMTP_HOST ?? "smtp.sendgrid.net";
const emailServerPort = Number.parseInt(
  process.env.EMAIL_SERVER_PORT ?? process.env.SENDGRID_SMTP_PORT ?? "587",
  10,
);
const emailServerUser = process.env.EMAIL_SERVER_USER ?? process.env.SENDGRID_SMTP_USER ?? "apikey";
const emailServerPass =
  process.env.EMAIL_SERVER_PASSWORD ?? process.env.SENDGRID_SMTP_PASSWORD ?? sendgridApiKey ?? null;

const emailEnabled = Boolean(mailFrom && (emailServerUrl || emailServerPass));
const adapter = emailEnabled ? createMemoryAdapter() : undefined;

if (emailEnabled) {
  providers.push(
    Email({
      from: mailFrom,
      server: emailServerUrl ?? {
        host: emailServerHost,
        port: emailServerPort,
        auth: {
          user: emailServerUser,
          pass: emailServerPass ?? "",
        },
      },
    }),
  );
}

const appleClientId = process.env.APPLE_CLIENT_ID;
const appleClientSecret = process.env.APPLE_CLIENT_SECRET;

if (appleClientId && appleClientSecret) {
  providers.push(Apple({ clientId: appleClientId, clientSecret: appleClientSecret }));
}

const authSecret = process.env.NEXTAUTH_SECRET ?? process.env.AUTH_SECRET;
const backendJwtSecret = process.env.JWT_ACCESS_SECRET ?? process.env.JWT_SECRET;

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

export const authConfig: ExpressAuthConfig = {
  providers,
  secret: authSecret,
  adapter,
  session: { strategy: "jwt" },
  pages: { signIn: "/login", verifyRequest: "/login?sent=1" },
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
