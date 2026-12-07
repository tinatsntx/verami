import express, { type Request } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import sg from "@sendgrid/mail";
import rateLimit from "express-rate-limit";

import { prisma } from "../db/prisma";
import { AppError, asyncHandler } from "../middleware/errors";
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
const MIN_RETRY_IN_MS = 1000;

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

const TURNSTILE_ERROR_MESSAGE = "Complete the security check and try again.";

// Same token convention as routes/auth.ts: header first, then body.
function readTurnstileToken(req: Request): string | null {
  const headerToken = req.get("x-turnstile-token");
  if (typeof headerToken === "string" && headerToken.trim().length > 0) {
    return headerToken.trim();
  }
  const bodyToken = (req.body as { turnstileToken?: unknown } | undefined)?.turnstileToken;
  if (typeof bodyToken === "string" && bodyToken.trim().length > 0) {
    return bodyToken.trim();
  }
  return null;
}

// Returns true when the request may proceed. Fails closed in production when
// the secret is missing (verifyTurnstileToken treats an unset secret as
// "disabled", which is only acceptable outside production).
async function requireEmailRouteTurnstile(req: Request, res: express.Response): Promise<boolean> {
  // Loaded lazily: services/turnstile pulls in shared/env, whose NODE_ENV
  // validation would otherwise run when this module is first imported.
  const { isTurnstileEnabled, verifyTurnstileToken } = await import("../services/turnstile.js");
  if (process.env.NODE_ENV === "production" && !isTurnstileEnabled()) {
    console.error(
      "[authEmail] TURNSTILE_SECRET_KEY is not set; refusing public email verification requests in production.",
    );
    res.status(503).json({ error: "verification_unavailable" });
    return false;
  }
  const result = await verifyTurnstileToken(readTurnstileToken(req), req.ip ?? undefined);
  if (result.success) {
    return true;
  }
  throw new AppError(400, "VALIDATION_ERROR", TURNSTILE_ERROR_MESSAGE, {
    reason: result.reason === "missing_token" ? "turnstile_required" : "turnstile_failed",
    fields: { turnstileToken: [TURNSTILE_ERROR_MESSAGE] },
    retryable: result.reason === "service_unavailable",
  });
}

type EnsuredUser = {
  id: string;
  verified: boolean;
  verificationEmailSentAt: Date | null;
  created: boolean;
};

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: unknown } | null)?.code === "P2002";
}

const ENSURED_USER_SELECT = { id: true, verified: true, verificationEmailSentAt: true } as const;

// Find-or-create without racing: a concurrent create loses on the unique
// email constraint (P2002) and falls back to reading the winner's row.
async function ensureUserRow(email: string): Promise<EnsuredUser> {
  const existing = await prisma.user.findUnique({ where: { email }, select: ENSURED_USER_SELECT });
  if (existing) {
    return { ...existing, created: false };
  }
  try {
    const created = await prisma.user.create({
      data: { email, verified: false },
      select: ENSURED_USER_SELECT,
    });
    return { ...created, created: true };
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    const winner = await prisma.user.findUnique({ where: { email }, select: ENSURED_USER_SELECT });
    if (!winner) throw err;
    return { ...winner, created: false };
  }
}

// Undo a claim after a failed send so the member can retry immediately. Only
// resets the row if it still holds this request's claim timestamp. A previous
// value still inside the cooldown window can't have been the value we claimed
// over, so fall back to null in that case.
async function releaseSendSlot(email: string, claimedAt: Date, previous: Date | null) {
  const cutoff = claimedAt.getTime() - EMAIL_COOLDOWN_MS;
  const restoreTo = previous && previous.getTime() < cutoff ? previous : null;
  try {
    await prisma.user.updateMany({
      where: { email, verificationEmailSentAt: claimedAt },
      data: { verificationEmailSentAt: restoreTo },
    });
  } catch (err) {
    console.error("EMAIL VERIFICATION SLOT RELEASE ERROR", summarizeSendError(err));
  }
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

  // Issue (or re-issue) a verification email. Both public routes share one
  // handler so their responses cannot be used to tell new, unverified and
  // verified addresses apart.
  const handleEmailVerificationRequest = asyncHandler(async (req, res) => {
    const { email } = (req.body ?? {}) as { email?: string };
    if (typeof email !== "string" || !isValidEmail(email)) {
      return res.status(400).json({ error: "valid_email_required" });
    }
    const normalizedEmail = email.trim().toLowerCase();

    // Bot check runs before any DB read/write or send.
    if (!(await requireEmailRouteTurnstile(req, res))) {
      return;
    }

    const now = new Date();
    let claimedUser: EnsuredUser | null = null;
    try {
      const user = await ensureUserRow(normalizedEmail);
      const cutoff = new Date(now.getTime() - EMAIL_COOLDOWN_MS);
      // Atomic claim of the send slot: only one concurrent request can move
      // verificationEmailSentAt from "expired/null" to `now`. Applied to
      // verified users too, so cooldown behavior doesn't reveal verified state.
      const claim = await prisma.user.updateMany({
        where: {
          email: normalizedEmail,
          OR: [{ verificationEmailSentAt: null }, { verificationEmailSentAt: { lt: cutoff } }],
        },
        data: { verificationEmailSentAt: now },
      });

      if (claim.count !== 1) {
        const current = await prisma.user.findUnique({
          where: { email: normalizedEmail },
          select: { verificationEmailSentAt: true },
        });
        const retryInMs = Math.max(
          MIN_RETRY_IN_MS,
          remainingCooldownMs(current?.verificationEmailSentAt ?? null, new Date()),
        );
        res.set("Retry-After", String(Math.ceil(retryInMs / 1000)));
        return res.status(429).json({ error: "cooldown_active", retryInMs });
      }

      if (!user.verified) {
        claimedUser = user;
        const verifyBaseUrl = resolveVerifyBaseUrl(req);
        const redirectBaseUrl = resolveRedirectBase(req);
        await sendVerificationEmail(normalizedEmail, verifyBaseUrl, redirectBaseUrl);
        claimedUser = null;
      }

      if (user.created) {
        void notifyNewAccountSignup({
          email: normalizedEmail,
          userId: user.id ?? null,
          source: "email_verification_request",
        });
      }

      return res.json({ ok: true });
    } catch (err) {
      console.error("EMAIL VERIFICATION SEND ERROR", summarizeSendError(err));
      if (claimedUser) {
        await releaseSendSlot(normalizedEmail, now, claimedUser.verificationEmailSentAt);
      }
      return res.status(500).json({ error: "send_failed" });
    }
  });

  app.post("/api/auth/request-email", verifyLimiter, jsonBody, handleEmailVerificationRequest);
  app.post("/api/auth/resend-email", verifyLimiter, jsonBody, handleEmailVerificationRequest);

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
