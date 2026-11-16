import crypto from "node:crypto";
import { Router } from "express";
import type { Request } from "express";
import express from "express";
import { prisma } from "../db/prisma";
import Stripe from "stripe";
import { authMiddleware } from "../middleware/auth";
import { AppError, asyncHandler } from "../middleware/errors";

export const router = Router();

const stripeSecret = process.env.STRIPE_SECRET;
const stripe = stripeSecret ? new Stripe(stripeSecret, { apiVersion: "2023-10-16" }) : null;
const requireSignedInUser = authMiddleware();

const MOCK_TOKEN_TTL_MS = 10 * 60 * 1000;
const MAX_OUTSTANDING_MOCK_TOKENS = 10_000;
const TRUTHY_ENV_VALUES = new Set(["1", "true", "yes", "on"]);

type MockTokenEntry = { userId: string; expiresAt: number };

// Outstanding mock tokens, keyed by token. At most one per user (see TOKEN_BY_USER),
// expired entries are pruned on every start, and the total is hard-capped.
const TOKENS = new Map<string, MockTokenEntry>();
const TOKEN_BY_USER = new Map<string, string>();

function normalizeEmail(e?: string) {
  return (e || "").trim().toLowerCase();
}

function resolveVerifyMode(): string {
  return (process.env.VERIFY_MODE || "mock").toLowerCase();
}

function usesStripe(): boolean {
  return resolveVerifyMode() === "stripe" && stripe !== null;
}

function envEnabled(key: string): boolean {
  const value = (process.env[key] || "").trim().toLowerCase();
  return TRUTHY_ENV_VALUES.has(value);
}

// Mock verification is refused in production unless the existing explicit stub
// override is enabled. Read at request time so the decision follows the live env.
function ensureMockVerificationAllowed(): void {
  const isProduction = (process.env.NODE_ENV || "").trim().toLowerCase() === "production";
  if (!isProduction || envEnabled("ALLOW_STUB_TRUST_PROVIDERS_IN_PRODUCTION")) {
    return;
  }
  throw new AppError(403, "FORBIDDEN", "Mock verification is disabled", {
    reason: "mock_verification_disabled",
  });
}

async function requireVerifyUser(req: Request): Promise<{ id: string; email: string }> {
  const userId = req.user?.id;
  if (!userId) {
    throw new AppError(401, "UNAUTHORIZED", "Unauthorized");
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true },
  });
  if (!user) {
    throw new AppError(404, "NOT_FOUND", "User not found", { reason: "user_not_found" });
  }
  return user;
}

// The verified email is always the signed-in user's own. A supplied email is only
// accepted when it matches (case-insensitively); otherwise the request is refused.
function resolveOwnEmail(userEmail: string, requested: unknown): string {
  const own = normalizeEmail(userEmail);
  if (requested === undefined || requested === null || requested === "") {
    return own;
  }
  if (typeof requested !== "string" || normalizeEmail(requested) !== own) {
    throw new AppError(403, "FORBIDDEN", "Verification request does not match the authenticated account", {
      reason: "verification_email_mismatch",
    });
  }
  return own;
}

function revokeMockToken(token: string) {
  const entry = TOKENS.get(token);
  TOKENS.delete(token);
  if (entry && TOKEN_BY_USER.get(entry.userId) === token) {
    TOKEN_BY_USER.delete(entry.userId);
  }
}

function pruneMockTokens(now: number) {
  for (const [token, entry] of TOKENS) {
    if (entry.expiresAt <= now) {
      revokeMockToken(token);
    }
  }
  while (TOKENS.size >= MAX_OUTSTANDING_MOCK_TOKENS) {
    const oldest = TOKENS.keys().next().value;
    if (oldest === undefined) break;
    revokeMockToken(oldest);
  }
}

function issueMockToken(userId: string): string {
  const now = Date.now();
  const previous = TOKEN_BY_USER.get(userId);
  if (previous) {
    revokeMockToken(previous);
  }
  pruneMockTokens(now);
  const token = crypto.randomBytes(20).toString("hex");
  TOKENS.set(token, { userId, expiresAt: now + MOCK_TOKEN_TTL_MS });
  TOKEN_BY_USER.set(userId, token);
  return token;
}

// Single use: a matching, unexpired token is consumed. A token belonging to another
// user is left in place so that user can still complete their own flow.
function consumeMockToken(token: string, userId: string): boolean {
  const entry = TOKENS.get(token);
  if (!entry) {
    return false;
  }
  if (entry.expiresAt <= Date.now()) {
    revokeMockToken(token);
    return false;
  }
  if (entry.userId !== userId) {
    return false;
  }
  revokeMockToken(token);
  return true;
}

async function upsertIdentityIntoSnapshot(email: string, patch: any) {
  const row = await prisma.conciergeSnapshot.findUnique({ where: { email } }).catch(() => null);
  const data: any = row?.data || {};
  const next = { ...data, identity: { ...(data.identity || {}), ...patch } };
  if (row) {
    await prisma.conciergeSnapshot.update({ where: { email }, data: { data: next } });
  } else {
    await prisma.conciergeSnapshot.create({ data: { email, data: next } });
  }
}

router.post("/start", requireSignedInUser, asyncHandler(async (req, res) => {
  const user = await requireVerifyUser(req);
  const email = resolveOwnEmail(user.email, req.body?.email);
  if (!usesStripe()) {
    ensureMockVerificationAllowed();
  }

  try {
    if (!email) {
      return res.status(400).json({ ok: false, error: "missing email" });
    }

    if (usesStripe() && stripe) {
      const session = await stripe.identity.verificationSessions.create({
        type: "document",
        options: { document: { require_matching_selfie: true } },
        metadata: { email },
      });
      return res.json({ ok: true, mode: "stripe", client_secret: session.client_secret });
    }

    const token = issueMockToken(user.id);
    const completeUrl = "/v1/verify/mock/complete";
    return res.json({ ok: true, mode: "mock", token, completeUrl });
  } catch (err: any) {
    console.error("verify start error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
}));

router.post("/mock/complete", requireSignedInUser, asyncHandler(async (req, res) => {
  const user = await requireVerifyUser(req);
  ensureMockVerificationAllowed();

  try {
    const token = typeof req.body?.token === "string" ? req.body.token : "";
    if (!token || !consumeMockToken(token, user.id)) {
      return res.status(400).json({ ok: false, error: "invalid token" });
    }

    const now = new Date().toISOString();
    await upsertIdentityIntoSnapshot(normalizeEmail(user.email), { verified_today: true, verified_at: now });
    res.json({ ok: true, verified: true, verified_at: now });
  } catch (err: any) {
    console.error("verify mock complete error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
}));

// Called by Stripe and authenticated by signature, so it stays reachable without sign-in.
router.post("/webhook", express.raw({ type: "application/json" }), asyncHandler(async (req, res) => {
  try {
    if (!stripe) {
      return res.status(400).json({ ok: false, error: "stripe not configured" });
    }
    const sig = req.headers["stripe-signature"] as string;
    const secret = process.env.STRIPE_IDENTITY_WEBHOOK_SECRET!;
    const event = stripe.webhooks.constructEvent(req.body, sig, secret);
    if (event.type === "identity.verification_session.verified") {
      const session = event.data.object as Stripe.Identity.VerificationSession;
      const email = normalizeEmail(session.metadata?.email || "");
      if (email) {
        const now = new Date().toISOString();
        await upsertIdentityIntoSnapshot(email, { verified_today: true, verified_at: now });
      }
    }
    res.json({ received: true });
  } catch (err: any) {
    console.error("verify webhook error:", err?.message || err);
    res.status(400).json({ ok: false });
  }
}));

router.get("/status", requireSignedInUser, asyncHandler(async (req, res) => {
  const user = await requireVerifyUser(req);
  const email = resolveOwnEmail(user.email, req.query?.email);

  try {
    if (!email) {
      return res.status(400).json({ ok: false, error: "missing email" });
    }
    const row = await prisma.conciergeSnapshot.findUnique({ where: { email } }).catch(() => null);
    const idn = (row?.data as any)?.identity || {};
    res.json({
      ok: true,
      verified_today: !!idn.verified_today,
      verified_at: idn.verified_at || null,
    });
  } catch (err: any) {
    console.error("verify status error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
}));
