import { API_URL } from "../services/config";
import { authHeaders } from "./authHeaders";

/* existing */
export async function confirmPlan(email: string, withName: string, plan: any, notes?: string) {
  const r = await fetch(`${API_URL}/v1/calendar/confirm`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ email, withName, plan, notes }),
  });
  return r.json();
}

/* existing */
export async function listPlans(email: string) {
  const u = new URL(`${API_URL}/v1/calendar/list`);
  u.searchParams.set("email", email);
  const r = await fetch(u.toString(), { headers: authHeaders() });
  return r.json();
}

/* existing */
export async function cancelPlan(email: string, id: string) {
  const r = await fetch(`${API_URL}/v1/calendar/cancel`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ email, id }),
  });
  return r.json();
}

/* existing */
export function planIcsUrl(email: string, id: string, exportToken: string) {
  const u = new URL(`${API_URL}/v1/calendar/ics`);
  u.searchParams.set("email", email);
  u.searchParams.set("id", id);
  u.searchParams.set("token", exportToken);
  return u.toString();
}

/* existing */
export function planAppleUrl(email: string, id: string, exportToken: string) {
  const httpUrl = planIcsUrl(email, id, exportToken);
  try {
    const url = new URL(httpUrl);
    url.protocol = "webcal:";
    return url.toString();
  } catch {
    return httpUrl;
  }
}

/* existing */
export function planGoogleUrl(ev: any) {
  const { title, day, window, vibe, area, notes } = ev || {};
  const DOW: Record<string, number> = { sun:0, mon:1, tue:2, wed:3, thu:4, fri:5, sat:6 };
  function pad2(n: number) { return String(n).padStart(2, "0"); }
  function fmtUtc(dt: Date) {
    return `${dt.getUTCFullYear()}${pad2(dt.getUTCMonth()+1)}${pad2(dt.getUTCDate())}` +
           `T${dt.getUTCHours().toString().padStart(2,"0")}${dt.getUTCMinutes().toString().padStart(2,"0")}${dt.getUTCSeconds().toString().padStart(2,"0")}Z`;
  }
  function nextDateForDayLabel(label?: string) {
    const now = new Date();
    if (!label) { const t = new Date(now); t.setDate(now.getDate()+1); t.setHours(0,0,0,0); return t; }
    const tokens = String(label).toLowerCase().split(/[/|, ]+/).filter(Boolean);
    const k = tokens[0]?.slice(0,3) || "";
    const target = (k in DOW) ? DOW[k] : ((now.getDay()+1)%7);
    const res = new Date(now);
    const delta = (target - now.getDay() + 7) % 7 || 7;
    res.setDate(now.getDate()+delta);
    res.setHours(0,0,0,0);
    return res;
  }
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
    function to24(h:number, ap?:string|null){ if(!ap) return h; const A=ap.toLowerCase(); if(A==="am") return h===12?0:h; if(A==="pm") return h===12?12:h+12; return h; }
    H1 = to24(H1, ap1 as any); H2 = to24(H2, ap2 as any); if(!ap1 && ap2) H1 = to24(parseInt(h1,10), ap2 as any);
    if ((H2 < H1) || (H2 === H1 && M2 <= M1)) H2 = H1 + 1;
    return [H1,M1,H2,M2];
  }
  const base = nextDateForDayLabel(day);
  const [h1,m1,h2,m2] = parseWindow(window);
  const start = new Date(base); start.setHours(h1,m1,0,0);
  const end   = new Date(base); end.setHours(h2,m2,0,0);
  const ds = fmtUtc(start), de = fmtUtc(end);
  const summary = title || "Plan";
  const location = [vibe, area].filter(Boolean).join(" • ");
  const details = [notes ? `Notes: ${notes}` : null].filter(Boolean).join("\n");
  const u = new URL("https://calendar.google.com/calendar/render");
  u.searchParams.set("action","TEMPLATE");
  u.searchParams.set("text", summary);
  u.searchParams.set("dates", `${ds}/${de}`);
  if (details) u.searchParams.set("details", details);
  if (location) u.searchParams.set("location", location);
  u.searchParams.set("sf","true"); u.searchParams.set("output","xml");
  return u.toString();
}

/* existing (reminders) */
export async function setReminder(email: string, id: string, minutesBeforeOrPreset: number | string) {
  const body: any = { email, id };
  if (typeof minutesBeforeOrPreset === "number") body.minutesBefore = minutesBeforeOrPreset;
  else body.preset = minutesBeforeOrPreset;
  const r = await fetch(`${API_URL}/v1/calendar/reminder/set`, {
    method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify(body),
  });
  return r.json();
}
export async function clearReminder(email: string, id: string) {
  const r = await fetch(`${API_URL}/v1/calendar/reminder/clear`, {
    method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ email, id }),
  });
  return r.json();
}
export async function dismissReminder(email: string, id: string) {
  const r = await fetch(`${API_URL}/v1/calendar/reminder/dismiss`, {
    method: "POST", headers: authHeaders({ "Content-Type": "application/json" }), body: JSON.stringify({ email, id }),
  });
  return r.json();
}

/* existing */
export async function reschedulePlan(email: string, id: string, fields: { day?: string | null; window?: string | null; vibe?: string | null; area?: string | null; notes?: string | null }) {
  const body: any = { email, id, ...fields };
  const r = await fetch(`${API_URL}/v1/calendar/reschedule`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });
  return r.json();
}

/* NEW: request model-guided suggestions */
export async function suggestTimes(email: string, withName: string, base: any, constraints?: any) {
  const r = await fetch(`${API_URL}/v1/calendar/suggest`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ email, withName, base, constraints }),
  });
  return r.json();
}
