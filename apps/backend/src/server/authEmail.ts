import express, { type Request } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import sg from "@sendgrid/mail";
import rateLimit from "express-rate-limit";

import { prisma } from "../db/prisma";
import { asyncHandler } from "../middleware/errors";
import { readStableRuntimeSecret } from "../config/runtimeSecrets";
import { notifyNewAccountSignup } from "../services/signupNotification";

sg.setApiKey(process.env.SENDGRID_API_KEY || "");

const MAIL_FROM = process.env.MAIL_FROM || process.env.SENDGRID_SINGLE_SENDER || "no-reply@verami.app";
const MAIL_REPLY_TO = process.env.MAIL_REPLY_TO || "support@verami.app";
const EMAIL_JWT_SECRET = readStableRuntimeSecret("EMAIL_JWT_SECRET");
const VERIFY_BASE_URL =
  process.env.VERIFY_BASE_URL ||
  process.env.APP_URL ||
  process.env.FRONTEND_ORIGIN ||
  "https://www.verami.app";
const EMAIL_COOLDOWN_MS = 2 * 60 * 1000; // two minutes

const verifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 }) as unknown as express.RequestHandler;
const jsonBody = express.json();

const DEV_DEFAULTS = [
  "http://127.0.0.1:5173",
  "http://localhost:5173",
  "http://127.0.0.1:4173",
  "http://localhost:4173",
  "http://127.0.0.1:3000",
  "http://localhost:3000",
];

const EXTRA_ALLOWED_ORIGINS = [
  "https://duet-concierge-web.onrender.com",
  "https://verami.app",
  "https://www.verami.app",
  "https://intake.verami.app",
  "https://verami-landing.onrender.com",
  "https://verami-intake-web-node.onrender.com",
];

function isValidEmail(email: string): boolean {
  return /^\S+@\S+\.\S+$/.test(email);
}

function parseOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function normalizeBaseUrl(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

function buildAllowlist(): Set<string> {
  const nodeEnv = process.env.NODE_ENV ?? "development";
  const allowedEnv = parseOrigins(process.env.ALLOWED_ORIGINS ?? process.env.FRONTEND_ORIGIN);
  const allowlist = new Set<string>([...allowedEnv, ...EXTRA_ALLOWED_ORIGINS]);

  if (nodeEnv !== "production") {
    DEV_DEFAULTS.forEach((origin) => allowlist.add(origin));
  }

  return allowlist;
}

export function resolveVerifyBaseUrl(_req: Request): string {
  return normalizeBaseUrl(VERIFY_BASE_URL);
}

function resolveRedirectFallback(): string {
  const fallback =
    process.env.FRONTEND_ORIGIN ||
    process.env.APP_URL ||
    VERIFY_BASE_URL;
  return normalizeBaseUrl(fallback);
}

function resolveRedirectBase(req: Request): string {
  const allowlist = buildAllowlist();
  const origin = req.get("origin");
  if (origin && allowlist.has(origin)) {
    return origin;
  }
  const referer = req.get("referer");
  if (referer) {
    try {
      const refererOrigin = new URL(referer).origin;
      if (allowlist.has(refererOrigin)) {
        return refererOrigin;
      }
    } catch {
      // ignore invalid referer
    }
  }
  return resolveRedirectFallback();
}

function resolveRedirectFromQuery(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const origin = new URL(raw).origin;
    return buildAllowlist().has(origin) ? origin : null;
  } catch {
    return null;
  }
}

function buildVerifyHtml(email: string, url: string) {
  return `
    <div style="font-family:Inter,system-ui,sans-serif">
      <h2 style="margin:0 0 12px">Verify your email</h2>
      <p>Click the button below to confirm <b>${email}</b> on Verami.</p>
      <p><a href="${url}" style="display:inline-block;padding:12px 18px;background:#4F46E5;color:#fff;text-decoration:none;border-radius:8px">Verify Email</a></p>
      <p style="color:#6B7280;font-size:14px">If the button doesn't work, paste this link into your browser:<br>${url}</p>
    </div>
  `;
}

async function sendVerificationEmail(email: string, verifyBaseUrl: string, redirectBaseUrl: string) {
  const token = jwt.sign({ sub: email, purpose: "email-verify" }, EMAIL_JWT_SECRET, {
    expiresIn: "15m",
  });
  const verifyUrl = new URL("/api/auth/verify", verifyBaseUrl);
  verifyUrl.searchParams.set("token", token);
  if (redirectBaseUrl) {
    verifyUrl.searchParams.set("redirect", redirectBaseUrl);
  }
  const html = buildVerifyHtml(email, verifyUrl.toString());

  await sg.send({
    to: email,
    from: MAIL_FROM,
    replyTo: MAIL_REPLY_TO,
    subject: "Verify your email \u2022 Verami",
    html,
    trackingSettings: {
      clickTracking: {
        enable: false,
        enableText: false,
      },
    },
  });
}

function remainingCooldownMs(lastSentAt: Date | null | undefined, now: Date) {
  if (!lastSentAt) return 0;
  const diff = now.getTime() - lastSentAt.getTime();
  return diff >= EMAIL_COOLDOWN_MS ? 0 : EMAIL_COOLDOWN_MS - diff;
}

// Log-safe summary of a send failure. Never log the raw error: transport
// errors (e.g. AxiosError) carry request config, including the SendGrid
// Authorization header.
function summarizeSendError(err: unknown) {
  const e = err as { response?: { body?: unknown }; message?: unknown; code?: unknown } | null | undefined;
  if (e?.response?.body) return e.response.body;
  return { message: typeof e?.message === "string" ? e.message : "unknown_error", code: e?.code };
}

export function mountEmailRoutes(app: express.Express) {
  const nodeEnv = process.env.NODE_ENV;
  if (nodeEnv === "development" || nodeEnv === "test") {
    app.get("/api/_debug/ping-email", asyncHandler(async (req, res) => {
      const testTo = String(req.query.to || "").trim();
      if (!testTo) {
        return res.status(400).json({ error: "to required ?to=you@example.com" });
      }

      try {
        await sg.send({
          to: testTo,
          from: MAIL_FROM,
          replyTo: MAIL_REPLY_TO,
          subject: "Verami debug email",
          html: "<p>This is a test from /api/_debug/ping-email</p>",
          trackingSettings: {
            clickTracking: {
              enable: false,
              enableText: false,
            },
          },
        });
        return res.json({ ok: true, to: testTo, from: MAIL_FROM });
      } catch (err) {
        console.error("DEBUG SEND ERROR", summarizeSendError(err));
        return res.status(500).json({ error: "send_failed" });
      }
    }));
  }

  // Issue initial verification email
  app.post("/api/auth/request-email", verifyLimiter, jsonBody, asyncHandler(async (req, res) => {
    const { email } = (req.body ?? {}) as { email?: string };
    if (typeof email !== "string" || !isValidEmail(email)) {
      return res.status(400).json({ error: "valid_email_required" });
    }
    const normalizedEmail = email.trim().toLowerCase();

    try {
      const existingUser = await prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      });
      const now = new Date();
      const user = await prisma.user.upsert({
        where: { email: normalizedEmail },
        create: { email: normalizedEmail, verified: false },
        update: {},
        select: { id: true, verified: true, verificationEmailSentAt: true },
      });

      if (user.verified) {
        return res.json({ ok: true, alreadyVerified: true });
      }

      const retryInMs = remainingCooldownMs(user.verificationEmailSentAt, now);
      if (retryInMs > 0) {
        return res.status(429).json({ error: "cooldown_active", retryInMs });
      }

      const verifyBaseUrl = resolveVerifyBaseUrl(req);
      const redirectBaseUrl = resolveRedirectBase(req);
      await sendVerificationEmail(normalizedEmail, verifyBaseUrl, redirectBaseUrl);
      await prisma.user.update({
        where: { email: normalizedEmail },
        data: { verificationEmailSentAt: now },
      });
      if (!existingUser) {
        void notifyNewAccountSignup({
          email: normalizedEmail,
          userId: user.id ?? null,
          source: "email_verification_request",
        });
      }

      return res.json({ ok: true });
    } catch (err) {
      console.error("REQUEST SEND ERROR", summarizeSendError(err));
      return res.status(500).json({ error: "send_failed" });
    }
  }));

  // Resend verification email with cooldown enforcement
  app.post("/api/auth/resend-email", verifyLimiter, jsonBody, asyncHandler(async (req, res) => {
    const { email } = (req.body ?? {}) as { email?: string };
    if (typeof email !== "string" || !isValidEmail(email)) {
      return res.status(400).json({ error: "valid_email_required" });
    }

    try {
      const now = new Date();
      const user = await prisma.user.findUnique({
        where: { email },
        select: { verified: true, verificationEmailSentAt: true },
      });

      if (!user) {
        return res.status(404).json({ error: "not_found" });
      }

      if (user.verified) {
        return res.json({ ok: true, alreadyVerified: true });
      }

      const retryInMs = remainingCooldownMs(user.verificationEmailSentAt, now);
      if (retryInMs > 0) {
        return res.status(429).json({ error: "cooldown_active", retryInMs });
      }

      const verifyBaseUrl = resolveVerifyBaseUrl(req);
      const redirectBaseUrl = resolveRedirectBase(req);
      await sendVerificationEmail(email, verifyBaseUrl, redirectBaseUrl);
      await prisma.user.update({
        where: { email },
        data: { verificationEmailSentAt: now },
      });

      return res.json({ ok: true });
    } catch (err) {
      console.error("RESEND SEND ERROR", summarizeSendError(err));
      return res.status(500).json({ error: "send_failed" });
    }
  }));

  // Verify token and mark account verified
  app.get("/api/auth/verify", asyncHandler(async (req, res) => {
    const { token, redirect } = req.query as { token?: string; redirect?: string };
    const redirectBase =
      resolveRedirectFromQuery(typeof redirect === "string" ? redirect : undefined) ?? resolveRedirectFallback();
    if (!token) {
      return res.redirect(`${redirectBase}/dashboard?verified=0`);
    }

    try {
      const payload = jwt.verify(String(token), EMAIL_JWT_SECRET) as JwtPayload;
      if (payload.purpose !== "email-verify") {
        throw new Error("invalid-purpose");
      }

      const email = String(payload.sub ?? "");
      if (!email || !isValidEmail(email)) {
        throw new Error("invalid-email");
      }

      const now = new Date();
      const updatedUser = await prisma.user.update({
        where: { email },
        data: {
          verified: true,
          verifiedAt: now,
          verificationEmailSentAt: null,
        },
        select: {
          intakeComplete: true,
        },
      });

      const destinationPath = updatedUser.intakeComplete ? "/dashboard" : "/intake/account";
      const redirectParams = new URLSearchParams({ verified: "1", email });
      return res.redirect(`${redirectBase}${destinationPath}?${redirectParams.toString()}`);
    } catch (err) {
      const error = err as any;
      console.error("verify error", error?.message ?? error);
      return res.redirect(`${redirectBase}/dashboard?verified=0`);
    }
  }));
}
