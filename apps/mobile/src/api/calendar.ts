import { API_URL } from "../services/config";

export async function confirmPlan(email: string, withName: string, plan: any, notes?: string) {
  const r = await fetch(`${API_URL}/v1/calendar/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, withName, plan, notes }),
  });
  return r.json();
}

export async function listPlans(email: string) {
  const u = new URL(`${API_URL}/v1/calendar/list`);
  u.searchParams.set("email", email);
  const r = await fetch(u.toString());
  return r.json();
}

export async function cancelPlan(email: string, id: string) {
  const r = await fetch(`${API_URL}/v1/calendar/cancel`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, id }),
  });
  return r.json();
}

// NEW: build the .ics download URL for a plan
export function planIcsUrl(email: string, id: string) {
  const u = new URL(`${API_URL}/v1/calendar/ics`);
  u.searchParams.set("email", email);
  u.searchParams.set("id", id);
  return u.toString();
}
