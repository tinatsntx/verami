import crypto from "node:crypto";
import { Router } from "express";
import express from "express";
import { prisma } from "../db/prisma";
import Stripe from "stripe";

export const router = Router();

const VERIFY_MODE = (process.env.VERIFY_MODE || "mock").toLowerCase();
const stripeSecret = process.env.STRIPE_SECRET;
const stripe = stripeSecret ? new Stripe(stripeSecret, { apiVersion: "2023-10-16" }) : null;

const TOKENS = new Map<string, string>();

function normalizeEmail(e?: string) {
  return (e || "").trim().toLowerCase();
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

router.post("/start", async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    if (!email) {
      return res.status(400).json({ ok: false, error: "missing email" });
    }

    if (VERIFY_MODE === "stripe" && stripe) {
      const session = await stripe.identity.verificationSessions.create({
        type: "document",
        options: { document: { require_matching_selfie: true } },
        metadata: { email },
      });
      return res.json({ ok: true, mode: "stripe", client_secret: session.client_secret });
    }

    const token = crypto.randomBytes(20).toString("hex");
    TOKENS.set(token, email);
    const completeUrl = `/v1/verify/mock/complete?token=${token}`;
    return res.json({ ok: true, mode: "mock", token, completeUrl });
  } catch (err: any) {
    console.error("verify start error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.post("/mock/complete", async (req, res) => {
  try {
    const token = String(req.body?.token || req.query?.token || "");
    const email = TOKENS.get(token);
    if (!email) {
      return res.status(400).json({ ok: false, error: "invalid token" });
    }

    TOKENS.delete(token);
    const now = new Date().toISOString();
    await upsertIdentityIntoSnapshot(email, { verified_today: true, verified_at: now });
    res.json({ ok: true, verified: true, verified_at: now });
  } catch (err: any) {
    console.error("verify mock complete error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.post("/webhook", express.raw({ type: "application/json" }), async (req, res) => {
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
});

router.get("/status", async (req, res) => {
  try {
    const email = normalizeEmail(String(req.query?.email || ""));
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
});
