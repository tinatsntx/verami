import express from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import sg from "@sendgrid/mail";
import rateLimit from "express-rate-limit";

import { prisma } from "../db/prisma";

sg.setApiKey(process.env.SENDGRID_API_KEY || "");

const MAIL_FROM = process.env.MAIL_FROM || process.env.SENDGRID_SINGLE_SENDER || "no-reply@verami.app";
const MAIL_REPLY_TO = process.env.MAIL_REPLY_TO || "support@verami.app";
const EMAIL_JWT_SECRET = process.env.EMAIL_JWT_SECRET || "dev-secret";
const VERIFY_BASE_URL = process.env.VERIFY_BASE_URL || "https://www.verami.app";
const EMAIL_COOLDOWN_MS = 2 * 60 * 1000; // two minutes

const verifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 10 }) as unknown as express.RequestHandler;
const jsonBody = express.json();

function isValidEmail(email: string): boolean {
  return /^\S+@\S+\.\S+$/.test(email);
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

async function sendVerificationEmail(email: string) {
  const token = jwt.sign({ sub: email, purpose: "email-verify" }, EMAIL_JWT_SECRET, {
    expiresIn: "15m",
  });
  const verifyUrl = `${VERIFY_BASE_URL}/api/auth/verify?token=${encodeURIComponent(token)}`;
  const html = buildVerifyHtml(email, verifyUrl);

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

export function mountEmailRoutes(app: express.Express) {
  app.get("/api/_debug/ping-email", async (req, res) => {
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
      const detail = (err as any)?.response?.body || err;
      console.error("DEBUG SEND ERROR", detail);
      return res.status(500).json({ error: "send_failed", detail });
    }
  });

  // Issue initial verification email
  app.post("/api/auth/request-email", verifyLimiter, jsonBody, async (req, res) => {
    const { email } = (req.body ?? {}) as { email?: string };
    if (typeof email !== "string" || !isValidEmail(email)) {
      return res.status(400).json({ error: "valid_email_required" });
    }

    try {
      const now = new Date();
      const user = await prisma.user.upsert({
        where: { email },
        create: { email, verified: false },
        update: {},
        select: { verified: true, verificationEmailSentAt: true },
      });

      if (user.verified) {
        return res.json({ ok: true, alreadyVerified: true });
      }

      const retryInMs = remainingCooldownMs(user.verificationEmailSentAt, now);
      if (retryInMs > 0) {
        return res.status(429).json({ error: "cooldown_active", retryInMs });
      }

      await sendVerificationEmail(email);
      await prisma.user.update({
        where: { email },
        data: { verificationEmailSentAt: now },
      });

      return res.json({ ok: true });
    } catch (err) {
      const detail = (err as any)?.response?.body || err;
      console.error("REQUEST SEND ERROR", detail);
      return res.status(500).json({ error: "send_failed", detail });
    }
  });

  // Resend verification email with cooldown enforcement
  app.post("/api/auth/resend-email", verifyLimiter, jsonBody, async (req, res) => {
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

      await sendVerificationEmail(email);
      await prisma.user.update({
        where: { email },
        data: { verificationEmailSentAt: now },
      });

      return res.json({ ok: true });
    } catch (err) {
      const detail = (err as any)?.response?.body || err;
      console.error("RESEND SEND ERROR", detail);
      return res.status(500).json({ error: "send_failed", detail });
    }
  });

  // Verify token and mark account verified
  app.get("/api/auth/verify", async (req, res) => {
    const { token } = req.query as { token?: string };
    if (!token) {
      return res.redirect("/intake/account?verified=0");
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

      await prisma.user.update({
        where: { email },
        data: {
          verified: true,
          verifiedAt: new Date(),
          verificationEmailSentAt: null,
        },
      });

      const redirectParams = new URLSearchParams({ verified: "1", email });
      return res.redirect(`/intake/account?${redirectParams.toString()}`);
    } catch (err) {
      const error = err as any;
      console.error("verify error", error?.message ?? error);
      return res.redirect("/intake/account?verified=0");
    }
  });
}
