import { Router } from "express";
import { prisma } from "../db/prisma";
import crypto from "crypto";

export const router = Router();

function normalizeEmail(e?: string) {
  return (e || "").trim().toLowerCase();
}

async function withSnapshot(email: string, mut: (data: any) => any) {
  const row = await prisma.conciergeSnapshot.findUnique({ where: { email } }).catch(() => null);
  const base: any = row?.data || {};
  const next = mut(base) ?? base;
  if (row) {
    await prisma.conciergeSnapshot.update({ where: { email }, data: { data: next } });
  } else {
    await prisma.conciergeSnapshot.create({ data: { email, data: next } });
  }
  return next;
}

/**
 * POST /v1/calendar/confirm
 * body: { email: string, withName: string, plan: { day, window, vibe, area }, notes?: string }
 * returns: { ok, event }
 */
router.post("/confirm", async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const withName = String(req.body?.withName || "").trim();
    const plan = req.body?.plan || null;
    const notes = (req.body?.notes ?? "").toString();

    if (!email || !withName || !plan) {
      return res.status(400).json({ ok: false, error: "missing email/withName/plan" });
    }

    const id = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    const vibeName = plan.vibe ? plan.vibe[0].toUpperCase() + plan.vibe.slice(1) : "Plan";
    const title = vibeName + " with " + withName;

    const entry = {
      id,
      withName,
      title,
      day: plan.day ?? null,
      window: plan.window ?? null,
      vibe: plan.vibe ?? null,
      area: plan.area ?? null,
      notes: notes || null,
      status: "confirmed",
      createdAt,
    };

    await withSnapshot(email, (data: any) => {
      const cal = data.calendar || {};
      const arr = Array.isArray(cal.confirmations) ? cal.confirmations : [];
      return { ...data, calendar: { ...cal, confirmations: [entry, ...arr] } };
    });

    res.json({ ok: true, event: entry });
  } catch (err: any) {
    console.error("calendar confirm error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

/**
 * GET /v1/calendar/list?email=...
 * returns: { ok, events: [] }
 */
router.get("/list", async (req, res) => {
  try {
    const email = normalizeEmail(String(req.query?.email || ""));
    if (!email) return res.status(400).json({ ok: false, error: "missing email" });
    const row = await prisma.conciergeSnapshot.findUnique({ where: { email } }).catch(() => null);
    const list = ((row?.data as any)?.calendar?.confirmations) || [];
    res.json({ ok: true, events: list });
  } catch (err: any) {
    console.error("calendar list error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

/**
 * POST /v1/calendar/cancel
 * body: { email, id }
 * returns: { ok, event }
 */
router.post("/cancel", async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const id = String(req.body?.id || "");
    if (!email || !id) return res.status(400).json({ ok: false, error: "missing email/id" });

    const next = await withSnapshot(email, (data: any) => {
      const cal = data.calendar || {};
      const arr = Array.isArray(cal.confirmations) ? cal.confirmations : [];
      const updated = arr.map((e: any) => (e.id === id ? { ...e, status: "canceled" } : e));
      return { ...data, calendar: { ...cal, confirmations: updated } };
    });

    const ev = (next.calendar?.confirmations || []).find((e: any) => e.id === id);
    res.json({ ok: true, event: ev || null });
  } catch (err: any) {
    console.error("calendar cancel error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

