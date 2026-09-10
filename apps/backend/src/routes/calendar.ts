import { resolveOpenAIModel } from "@duet/conversational-profiler";
import { Router } from "express";
import { prisma } from "../db/prisma";
import crypto from "crypto";
import { DEFAULTS } from "../config/defaults";
import { createResponse, parseResponseJson, toResponseInput } from "../ai/responsesClient";
import { asyncHandler } from "../middleware/errors";
import {
  assertAuthenticatedAccountEmail,
  requireAuthenticatedAccount,
} from "../services/authenticatedAccount";

export const router = Router();
export const publicRouter = Router();

router.use(
  asyncHandler(async (req, _res, next) => {
    const account = await requireAuthenticatedAccount(req);
    const suppliedEmail = req.method === "GET" ? req.query.email : req.body?.email;
    assertAuthenticatedAccountEmail(account, suppliedEmail);
    next();
  }),
);

function normalizeEmail(e?: string) {
  return (e || "").trim().toLowerCase();
}

function calendarExportSecret(): string {
  const configured = process.env.CALENDAR_EXPORT_SECRET || process.env.JWT_SECRET;
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("CALENDAR_EXPORT_SECRET or JWT_SECRET is required in production");
  }
  return "verami-calendar-test-secret";
}

export function createCalendarExportToken(email: string, id: string): string {
  return crypto
    .createHmac("sha256", calendarExportSecret())
    .update(`${normalizeEmail(email)}\0${id}`)
    .digest("base64url");
}

function isValidCalendarExportToken(email: string, id: string, suppliedToken: string): boolean {
  if (!suppliedToken) return false;
  const expected = Buffer.from(createCalendarExportToken(email, id));
  const supplied = Buffer.from(suppliedToken);
  return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
}

function withCalendarExportToken(email: string, event: any) {
  if (!event?.id) return event;
  return { ...event, exportToken: createCalendarExportToken(email, String(event.id)) };
}

const firstNonEmptyText = (...values: unknown[]): string => {
  for (const value of values) {
    if (typeof value !== "string") continue;
    const normalized = value.trim();
    if (normalized) return normalized;
  }
  return "";
};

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

/* ========================= Helpers (dates & parsing) ========================= */

const DOW: Record<string, number> = { sun:0, mon:1, tue:2, wed:3, thu:4, fri:5, sat:6 };

function pad2(n: number) { return String(n).padStart(2, "0"); }
function icsUtc(dt: Date) {
  return `${dt.getUTCFullYear()}${pad2(dt.getUTCMonth()+1)}${pad2(dt.getUTCDate())}` +
         `T${pad2(dt.getUTCHours())}${pad2(dt.getUTCMinutes())}${pad2(dt.getUTCSeconds())}Z`;
}
function icsNow() { return icsUtc(new Date()); }
function escapeICSText(s: string) {
  return String(s || "")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function nextDateForDayLabel(label?: string): Date {
  const now = new Date();
  if (!label) {
    const t = new Date(now); t.setDate(now.getDate() + 1); t.setHours(0,0,0,0); return t;
  }
  const tokens = String(label).toLowerCase().split(/[/|, ]+/).filter(Boolean);
  const k = tokens[0]?.slice(0,3) || "";
  const target = (k in DOW) ? DOW[k] : ((now.getDay()+1)%7);
  const res = new Date(now);
  const delta = (target - now.getDay() + 7) % 7 || 7; // upcoming (not “today”)
  res.setDate(now.getDate() + delta);
  res.setHours(0,0,0,0);
  return res;
}

/** parse "10–12", "6-8 pm", "10am-12pm", "18:30–20" ? [h1,m1,h2,m2] */
function parseWindow(win?: string): [number, number, number, number] {
  const def: [number, number, number, number] = [10,0,11,0];
  if (!win) return def;
  const s = String(win).toLowerCase().replace(/[–—]/g, "-").replace(/\s+/g, " ").trim();
  const re = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*-\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i;
  const m = s.match(re);
  if (!m) return def;
  const [, h1, m1, ap1, h2, m2, ap2] = m;
  let H1 = parseInt(h1, 10); const M1 = m1 ? parseInt(m1, 10) : 0;
  let H2 = parseInt(h2, 10); const M2 = m2 ? parseInt(m2, 10) : 0;

  function to24(h: number, ap?: string | null) {
    if (!ap) return h; // assume 24h
    const A = ap.toLowerCase();
    if (A === "am") return h === 12 ? 0 : h;
    if (A === "pm") return h === 12 ? 12 : h + 12;
    return h;
  }
  H1 = to24(H1, ap1 as any);
  H2 = to24(H2, ap2 as any);
  if (!ap1 && ap2) H1 = to24(parseInt(h1,10), ap2 as any);
  if ((H2 < H1) || (H2 === H1 && M2 <= M1)) H2 = H1 + 1; // ensure end > start
  return [H1, M1, H2, M2];
}

/** local start/end (dates) + ICS ready strings */
function computeEventTimes(dayLabel?: string, win?: string) {
  const date = nextDateForDayLabel(dayLabel || "");
  const [h1,m1,h2,m2] = parseWindow(win);
  const startLocal = new Date(date); startLocal.setHours(h1, m1, 0, 0);
  const endLocal   = new Date(date); endLocal.setHours(h2, m2, 0, 0);
  return { startLocal, endLocal, dtStartUtc: icsUtc(startLocal), dtEndUtc: icsUtc(endLocal) };
}

function fmtAmPm(h: number, m: number) {
  const ap = h >= 12 ? "pm" : "am";
  let hh = h % 12; if (hh === 0) hh = 12;
  return m ? `${hh}:${String(m).padStart(2,"0")} ${ap}` : `${hh} ${ap}`;
}
function formatWindow(h1:number,m1:number,h2:number,m2:number){
  const ap1 = h1 >= 12 ? "pm" : "am";
  const ap2 = h2 >= 12 ? "pm" : "am";
  const left = fmtAmPm(h1,m1).replace(" am","").replace(" pm","");
  if (ap1 === ap2 && m1===0 && m2===0) return `${left}-${(h2%12)||12} ${ap2}`;
  const right = fmtAmPm(h2,m2);
  return `${fmtAmPm(h1,m1)}-${right}`;
}
function shiftWindow(win?: string, hours=0) {
  const [H1,M1,H2,M2] = parseWindow(win);
  return formatWindow(H1+hours, M1, H2+hours, M2);
}
function dayLabelAfter(label?: string) {
  const now = new Date();
  const labels = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  if (!label) return labels[(now.getDay()+1)%7];
  const idx = labels.findIndex(d => d.toLowerCase() === label.slice(0,3).toLowerCase());
  const next = idx < 0 ? (now.getDay()+1)%7 : (idx+1)%7;
  return labels[next];
}
function weekendFallback() {
  const now = new Date();
  const labels = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  // pick upcoming Fri or Sat
  let d = (now.getDay()+1)%7;
  while (labels[d] !== "Fri" && labels[d] !== "Sat") d = (d+1)%7;
  return labels[d];
}
function minutesFromPreset(preset: string | number): number {
  if (typeof preset === "number") return Math.max(1, Math.floor(preset));
  const p = String(preset).toLowerCase();
  if (p === "30m") return 30;
  if (p === "1h") return 60;
  if (p === "2h") return 120;
  if (p === "1d") return 1440;
  return 60; // default 1h
}

/* ========================= CREATE / LIST / CANCEL ========================= */

/** POST /v1/calendar/confirm */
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
    const title = `${plan.vibe ? (String(plan.vibe).charAt(0).toUpperCase() + String(plan.vibe).slice(1)) : "Plan"} with ${withName}`;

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
      reminder: null as any, // { minutesBefore, preset, triggerAtUtc, dismissed, createdAt }
    };

    await withSnapshot(email, (data: any) => {
      const cal = data.calendar || {};
      const arr = Array.isArray(cal.confirmations) ? cal.confirmations : [];
      return { ...data, calendar: { ...cal, confirmations: [entry, ...arr] } };
    });

    res.json({ ok: true, event: withCalendarExportToken(email, entry) });
  } catch (err: any) {
    console.error("calendar confirm error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

/** GET /v1/calendar/list?email=... */
router.get("/list", async (req, res) => {
  try {
    const email = normalizeEmail(String(req.query?.email || ""));
    if (!email) return res.status(400).json({ ok: false, error: "missing email" });
    const row = await prisma.conciergeSnapshot.findUnique({ where: { email } }).catch(() => null);
    const list = ((row?.data as any)?.calendar?.confirmations) || [];
    res.json({ ok: true, events: list.map((event: any) => withCalendarExportToken(email, event)) });
  } catch (err: any) {
    console.error("calendar list error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

/** POST /v1/calendar/cancel  body: { email, id } */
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
    res.json({ ok: true, event: withCalendarExportToken(email, ev || null) });
  } catch (err: any) {
    console.error("calendar cancel error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

/* =============================== REMINDERS =============================== */

router.post("/reminder/set", async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const id = String(req.body?.id || "");
    const minutesBefore = minutesFromPreset(req.body?.minutesBefore ?? req.body?.preset ?? "1h");
    if (!email || !id) return res.status(400).json({ ok: false, error: "missing email/id" });

    let updated: any = null;
    await withSnapshot(email, (data: any) => {
      const cal = data.calendar || {};
      const arr = Array.isArray(cal.confirmations) ? cal.confirmations : [];
      const now = new Date().toISOString();
      const mapped = arr.map((e: any) => {
        if (e.id !== id) return e;
        const { startLocal } = computeEventTimes(e.day, e.window);
        const triggerAt = new Date(startLocal.getTime() - minutesBefore * 60000);
        const reminder = {
          minutesBefore,
          preset: typeof req.body?.preset === "string" ? req.body.preset : null,
          triggerAtUtc: triggerAt.toISOString(),
          dismissed: false,
          createdAt: now,
        };
        const ev = { ...e, reminder };
        updated = ev;
        return ev;
      });
      return { ...data, calendar: { ...cal, confirmations: mapped } };
    });

    res.json({ ok: true, event: withCalendarExportToken(email, updated) });
  } catch (err: any) {
    console.error("calendar reminder set error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.post("/reminder/clear", async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const id = String(req.body?.id || "");
    if (!email || !id) return res.status(400).json({ ok: false, error: "missing email/id" });

    let updated: any = null;
    await withSnapshot(email, (data: any) => {
      const cal = data.calendar || {};
      const arr = Array.isArray(cal.confirmations) ? cal.confirmations : [];
      const mapped = arr.map((e: any) => (e.id === id ? { ...e, reminder: null } : e));
      updated = mapped.find((e: any) => e.id === id);
      return { ...data, calendar: { ...cal, confirmations: mapped } };
    });

    res.json({ ok: true, event: withCalendarExportToken(email, updated) });
  } catch (err: any) {
    console.error("calendar reminder clear error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.post("/reminder/dismiss", async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const id = String(req.body?.id || "");
    if (!email || !id) return res.status(400).json({ ok: false, error: "missing email/id" });

    let updated: any = null;
    await withSnapshot(email, (data: any) => {
      const cal = data.calendar || {};
      const arr = Array.isArray(cal.confirmations) ? cal.confirmations : [];
      const mapped = arr.map((e: any) => {
        if (e.id !== id) return e;
        const reminder = e.reminder ? { ...e.reminder, dismissed: true } : null;
        const ev = { ...e, reminder };
        return ev;
      });
      updated = mapped.find((e: any) => e.id === id);
      return { ...data, calendar: { ...cal, confirmations: mapped } };
    });

    res.json({ ok: true, event: withCalendarExportToken(email, updated) });
  } catch (err: any) {
    console.error("calendar reminder dismiss error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

/* =============================== RESCHEDULE =============================== */

/** POST /v1/calendar/reschedule
 * body: { email, id, day?, window?, vibe?, area?, notes? }
 * updates provided fields; re-computes reminder.triggerAtUtc if reminder exists and not dismissed
 */
router.post("/reschedule", async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const id = String(req.body?.id || "");
    if (!email || !id) return res.status(400).json({ ok: false, error: "missing email/id" });

    const updates = {
      day: req.body?.day,
      window: req.body?.window,
      vibe: req.body?.vibe,
      area: req.body?.area,
      notes: req.body?.notes,
    };

    let updated: any = null;
    await withSnapshot(email, (data: any) => {
      const cal = data.calendar || {};
      const arr = Array.isArray(cal.confirmations) ? cal.confirmations : [];
      const mapped = arr.map((e: any) => {
        if (e.id !== id) return e;

        const next = { ...e };
        // Only apply provided keys (undefined means keep; empty string -> null)
        for (const k of Object.keys(updates) as (keyof typeof updates)[]) {
          const v = (updates as any)[k];
          if (v === undefined) continue;
          (next as any)[k] = (typeof v === "string" && v.trim() === "") ? null : v;
        }

        // If there is an active reminder, re-compute trigger from new start time
        if (next.reminder && !next.reminder.dismissed) {
          const { startLocal } = computeEventTimes(next.day, next.window);
          const minutesBefore = Number(next.reminder.minutesBefore || 60);
          const triggerAt = new Date(startLocal.getTime() - minutesBefore * 60000);
          next.reminder = { ...next.reminder, triggerAtUtc: triggerAt.toISOString() };
        }

        updated = next;
        return next;
      });
      return { ...data, calendar: { ...cal, confirmations: mapped } };
    });

    res.json({ ok: true, event: withCalendarExportToken(email, updated) });
  } catch (err: any) {
    console.error("calendar reschedule error:", err?.message || err);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

/** POST /v1/calendar/suggest
 * body: {
 *   email: string, withName: string,
 *   base?: { day?:string|null, window?:string|null, vibe?:string|null, area?:string|null, notes?:string|null },
 *   constraints?: { yourWindows?:string[], theirWindows?:string[], area?:string }
 * }
 * returns: { ok, suggestions: { day, window, vibe, area, why }[] }
 */
router.post("/suggest", async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const withName = String(req.body?.withName || "").trim();
    const base = req.body?.base || {};
    const cons = req.body?.constraints || {};
    if (!email || !withName) return res.status(400).json({ ok:false, error:"missing email/withName" });

    const yourWins: string[] = Array.isArray(cons.yourWindows) ? cons.yourWindows.filter(Boolean) : [];
    const theirWins: string[] = Array.isArray(cons.theirWindows) ? cons.theirWindows.filter(Boolean) : [];
    const area = firstNonEmptyText(cons.area, base.area);

    // Build a small candidate set around the base
    const Bday = (base.day as string|undefined) || weekendFallback();
    const Bwin = (base.window as string|undefined) || "6-8 pm";
    const Bvibe = (base.vibe as string|undefined) || "casual";
    const Barea = area || firstNonEmptyText(base.city, cons.city, req.body?.city, DEFAULTS.pilotCity);

    const cands = [
      { day: Bday, window: shiftWindow(Bwin,-1), vibe: Bvibe, area: Barea, why: "Slightly earlier slot for easier logistics." },
      { day: Bday, window: shiftWindow(Bwin, 1), vibe: Bvibe, area: Barea, why: "Slightly later slot to avoid rush." },
      { day: dayLabelAfter(Bday), window: Bwin, vibe: Bvibe, area: Barea, why: "Same window on the next day." },
      { day: weekendFallback(), window: "7-9 pm", vibe: Bvibe, area: Barea, why: "Popular evening window." }
    ];

    // Try model-guided selection; strict JSON
    async function modelPick(): Promise<any[]> {
      if (!process.env.OPENAI_API_KEY) return [];
      const resp = await createResponse({
        tag: "calendar_suggest",
        model: resolveOpenAIModel("calendar"),
        jsonSchema: {
          name: "calendar_suggestions",
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["suggestions"],
            properties: {
              suggestions: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["day", "window", "vibe", "area", "why"],
                  properties: {
                    day: { type: "string" },
                    window: { type: "string" },
                    vibe: { type: "string" },
                    area: { type: "string" },
                    why: { type: "string" },
                  },
                },
              },
            },
          },
        },
        input: toResponseInput([
          {
            role: "system",
            content:
              "You are a scheduling assistant for a dating app. " +
              "Pick the best 2-3 options that satisfy overlap between BOTH people's typical windows when provided. " +
              "Prefer short travel and clear times. " +
              "Rules: day must be one of Sun/Mon/Tue/Wed/Thu/Fri/Sat; window like '6-8 pm'; 'why' <= 20 words; keep area unchanged; never include sensitive traits.",
          },
          {
            role: "user",
            content: JSON.stringify({
              base: { day: Bday, window: Bwin, vibe: Bvibe, area: Barea },
              yourWindows: yourWins,
              theirWindows: theirWins,
              candidates: cands,
            }),
          },
        ]),
      });
      const obj = parseResponseJson<{ suggestions?: any[] }>(resp);
      return Array.isArray(obj?.suggestions) ? obj.suggestions : [];
    }

    let chosen = await modelPick();

    // Fallback: top 3 heuristics
    if (!Array.isArray(chosen) || chosen.length === 0) {
      chosen = cands.slice(0,3);
    }

    // Sanitize & dedupe
    const validDay = new Set(["Sun","Mon","Tue","Wed","Thu","Fri","Sat"]);
    const seen = new Set<string>();
    const suggestions = [];
    for (const s of chosen) {
      const day = (s?.day || Bday).toString().slice(0,3);
      if (!validDay.has(day)) continue;
      const window = (s?.window || Bwin).toString();
      const vibe = (s?.vibe ?? Bvibe) || null;
      const outArea = (s?.area ?? Barea) || null;
      const why = (s?.why || "Good overlap and simple logistics.").toString().slice(0,160);
      const key = `${day}|${window}|${vibe}|${outArea}`;
      if (seen.has(key)) continue;
      seen.add(key);
      suggestions.push({ day, window, vibe, area: outArea, why });
      if (suggestions.length >= 3) break;
    }

    return res.json({ ok: true, suggestions });
  } catch (err:any) {
    console.error("calendar suggest error:", err?.message || err);
    return res.status(500).json({ ok:false, error:"server error" });
  }
});
/* ============================== ICS EXPORT ============================== */

/** GET /v1/calendar/ics?email=...&id=... ? .ics download (includes VALARM if reminder exists) */
publicRouter.get("/ics", async (req, res) => {
  try {
    const email = normalizeEmail(String(req.query?.email || ""));
    const id = String(req.query?.id || "");
    const token = String(req.query?.token || "");
    if (!email || !id || !isValidCalendarExportToken(email, id, token)) {
      return res.status(404).send("not found");
    }

    const row = await prisma.conciergeSnapshot.findUnique({ where: { email } }).catch(() => null);
    const events = ((row?.data as any)?.calendar?.confirmations) || [];
    const ev = events.find((e: any) => e.id === id);
    if (!ev) return res.status(404).send("not found");

    const { dtStartUtc, dtEndUtc } = computeEventTimes(ev.day, ev.window);
    const summary = ev.title || `Plan with ${ev.withName}`;
    const city = firstNonEmptyText(
      ev.city,
      ev.locationCity,
      ev.cityName,
      ev.profileCity,
      DEFAULTS.pilotCity,
    );
    const location = [ev.vibe, ev.area, city].filter(Boolean).join(" • ");
    const descParts = [
      `Organizer: ${email}`,
      ev.notes ? `Notes: ${ev.notes}` : null,
      ev.reminder?.minutesBefore ? `Reminder: ${ev.reminder.minutesBefore} minutes before` : null
    ].filter(Boolean);

    const alarm =
      ev.reminder?.minutesBefore
        ? (
          "BEGIN:VALARM\r\n" +
          `TRIGGER:-PT${Math.max(1, Number(ev.reminder.minutesBefore))}M\r\n` +
          "ACTION:DISPLAY\r\n" +
          "DESCRIPTION:Reminder\r\n" +
          "END:VALARM\r\n"
        )
        : "";

    const ics =
      "BEGIN:VCALENDAR\r\n" +
      "VERSION:2.0\r\n" +
      "PRODID:-//Duet Concierge//Calendar//EN\r\n" +
      "CALSCALE:GREGORIAN\r\n" +
      "METHOD:PUBLISH\r\n" +
      "BEGIN:VEVENT\r\n" +
      `UID:${ev.id}@duet-concierge\r\n` +
      `DTSTAMP:${icsNow()}\r\n` +
      `DTSTART:${dtStartUtc}\r\n` +
      `DTEND:${dtEndUtc}\r\n` +
      `SUMMARY:${escapeICSText(summary)}\r\n` +
      `DESCRIPTION:${escapeICSText(descParts.join("\\n"))}\r\n` +
      (location ? `LOCATION:${escapeICSText(location)}\r\n` : "") +
      "STATUS:CONFIRMED\r\n" +
      alarm +
      "END:VEVENT\r\n" +
      "END:VCALENDAR\r\n";

    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="plan-${ev.id}.ics"`);
    res.setHeader("Cache-Control", "no-store");
    res.send(ics);
  } catch (err: any) {
    console.error("calendar ics error:", err?.message || err);
    res.status(500).send("server error");
  }
});
