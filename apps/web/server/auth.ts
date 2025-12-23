import Apple from "@auth/core/providers/apple";
import Email from "@auth/core/providers/email";
import Google from "@auth/core/providers/google";
import type { ExpressAuthConfig } from "@auth/express";
import jwt from "jsonwebtoken";
import sg from "@sendgrid/mail";

const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;

if (!googleClientId || !googleClientSecret) {
  throw new Error("Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET.");
}

const providers: ExpressAuthConfig["providers"] = [
  Google({ clientId: googleClientId, clientSecret: googleClientSecret }),
];

const sendgridApiKey = process.env.SENDGRID_API_KEY;
const mailFromName = process.env.MAIL_FROM_NAME ?? "Verami";
const mailFromEmail =
  process.env.MAIL_FROM_EMAIL ?? process.env.MAIL_FROM ?? process.env.SENDGRID_SINGLE_SENDER ?? null;
const mailFrom =
  mailFromEmail ? (mailFromName ? `${mailFromName} <${mailFromEmail}>` : mailFromEmail) : null;

if (sendgridApiKey && mailFrom) {
  sg.setApiKey(sendgridApiKey);
  providers.push(
    Email({
      from: mailFrom,
      sendVerificationRequest: async ({ identifier, url }) => {
        const safeEmail = identifier.replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const html = `
          <div style="font-family:Inter,system-ui,sans-serif">
            <h2 style="margin:0 0 12px">Sign in to Verami</h2>
            <p>Click the button below to sign in as <b>${safeEmail}</b>.</p>
            <p><a href="${url}" style="display:inline-block;padding:12px 18px;background:#4F46E5;color:#fff;text-decoration:none;border-radius:8px">Sign in to Verami</a></p>
            <p style="color:#6B7280;font-size:14px">If the button doesn't work, paste this link into your browser:<br>${url}</p>
          </div>
        `;
        await sg.send({
          to: identifier,
          from: mailFrom,
          subject: "Your Verami sign-in link",
          html,
          trackingSettings: {
            clickTracking: {
              enable: false,
              enableText: false,
            },
          },
        });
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
