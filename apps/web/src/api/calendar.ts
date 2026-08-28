import { API, getJSON, postJSON } from './http';

export type PlanReminder = {
  minutesBefore: number;
  preset?: string | null;
  triggerAtUtc: string;
  dismissed?: boolean;
  createdAt: string;
};

export type PlanEvent = {
  id: string;
  withName: string;
  title: string;
  day: string | null;
  window: string | null;
  vibe: string | null;
  area: string | null;
  notes: string | null;
  status: 'confirmed' | 'canceled';
  createdAt: string;
  reminder?: PlanReminder | null;
  exportToken: string;
};

export type SuggestedTimeOption = {
  day: string;
  window: string;
  vibe: string | null;
  area: string | null;
  why: string;
};

type ApiResult<T> = { ok: true; event: T } | { ok: false; error?: string };
type ListResult = { ok: true; events: PlanEvent[] } | { ok: false; error?: string };
type SuggestResult =
  | { ok: true; suggestions: SuggestedTimeOption[] }
  | { ok: false; error?: string };

type ReminderOptions =
  | { minutesBefore: number }
  | { preset: string }
  | { minutesBefore?: number; preset?: string };

function ensureOk<T>(result: ApiResult<T>): T {
  if (!result.ok) {
    throw new Error(result.error ?? 'Request failed');
  }
  return result.event;
}

export async function listPlans(email: string): Promise<PlanEvent[]> {
  const encoded = encodeURIComponent(email);
  const result = await getJSON<ListResult>(`/v1/calendar/list?email=${encoded}`);
  if (!result.ok) {
    throw new Error(result.error ?? 'Unable to load plans');
  }
  return Array.isArray(result.events) ? result.events : [];
}

export async function cancelPlan(email: string, id: string): Promise<PlanEvent> {
  const result = await postJSON<ApiResult<PlanEvent>>('/v1/calendar/cancel', { email, id });
  return ensureOk(result);
}

export async function setReminder(
  email: string,
  id: string,
  options: ReminderOptions,
): Promise<PlanEvent> {
  const body = { email, id, ...options };
  const result = await postJSON<ApiResult<PlanEvent>>('/v1/calendar/reminder/set', body);
  return ensureOk(result);
}

export async function clearReminder(email: string, id: string): Promise<PlanEvent> {
  const result = await postJSON<ApiResult<PlanEvent>>('/v1/calendar/reminder/clear', { email, id });
  return ensureOk(result);
}

export async function dismissReminder(email: string, id: string): Promise<PlanEvent> {
  const result = await postJSON<ApiResult<PlanEvent>>('/v1/calendar/reminder/dismiss', {
    email,
    id,
  });
  return ensureOk(result);
}

type ReschedulePayload = {
  day?: string | null;
  window?: string | null;
  vibe?: string | null;
  area?: string | null;
  notes?: string | null;
};

export async function reschedulePlan(
  email: string,
  id: string,
  updates: ReschedulePayload,
): Promise<PlanEvent> {
  const result = await postJSON<ApiResult<PlanEvent>>('/v1/calendar/reschedule', {
    email,
    id,
    ...updates,
  });
  return ensureOk(result);
}

export async function suggestTimes(
  email: string,
  withName: string,
  base: ReschedulePayload,
  constraints?: { yourWindows?: string[]; theirWindows?: string[]; area?: string },
): Promise<SuggestedTimeOption[]> {
  const result = await postJSON<SuggestResult>('/v1/calendar/suggest', {
    email,
    withName,
    base,
    constraints,
  });
  if (!result.ok) {
    throw new Error(result.error ?? 'Could not suggest times');
  }
  return Array.isArray(result.suggestions) ? result.suggestions : [];
}

export function planIcsUrl(email: string, id: string, exportToken: string): string {
  const url = new URL(`${API}/v1/calendar/ics`);
  url.searchParams.set('email', email);
  url.searchParams.set('id', id);
  url.searchParams.set('token', exportToken);
  return url.toString();
}

export function planAppleUrl(email: string, id: string, exportToken: string): string {
  const webcal = planIcsUrl(email, id, exportToken);
  try {
    const parsed = new URL(webcal);
    parsed.protocol = 'webcal:';
    return parsed.toString();
  } catch {
    return webcal;
  }
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function nextDateForDayLabel(label?: string): Date {
  const now = new Date();
  if (!label) {
    const next = new Date(now);
    next.setDate(now.getDate() + 1);
    next.setHours(0, 0, 0, 0);
    return next;
  }
  const tokens = label
    .toLowerCase()
    .split(/[\s,/-]+/)
    .filter(Boolean);
  const map: Record<string, number> = {
    sun: 0,
    mon: 1,
    tue: 2,
    wed: 3,
    thu: 4,
    fri: 5,
    sat: 6,
  };
  const key = tokens[0]?.slice(0, 3) ?? '';
  const target = key in map ? map[key] : (now.getDay() + 1) % 7;
  const next = new Date(now);
  const delta = (target - now.getDay() + 7) % 7 || 7;
  next.setDate(now.getDate() + delta);
  next.setHours(0, 0, 0, 0);
  return next;
}

function parseWindow(windowLabel?: string): [number, number, number, number] {
  const fallback: [number, number, number, number] = [18, 0, 19, 0];
  if (!windowLabel) return fallback;
  const normalized = windowLabel
    .toLowerCase()
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

  const match = normalized.match(
    /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*-\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i,
  );
  if (!match) return fallback;

  const [, h1, m1, ap1, h2, m2, ap2] = match;
  let startHour = Number.parseInt(h1, 10);
  const startMinute = m1 ? Number.parseInt(m1, 10) : 0;
  let endHour = Number.parseInt(h2, 10);
  const endMinute = m2 ? Number.parseInt(m2, 10) : 0;

  const to24 = (hour: number, suffix?: string | null) => {
    if (!suffix) return hour;
    const lower = suffix.toLowerCase();
    if (lower === 'am') return hour === 12 ? 0 : hour;
    if (lower === 'pm') return hour === 12 ? 12 : hour + 12;
    return hour;
  };

  startHour = to24(startHour, ap1 ?? null);
  endHour = to24(endHour, ap2 ?? null);
  if (!ap1 && ap2) {
    startHour = to24(Number.parseInt(h1, 10), ap2);
  }
  if (endHour < startHour || (endHour === startHour && endMinute <= startMinute)) {
    endHour = startHour + 1;
  }
  return [startHour, startMinute, endHour, endMinute];
}

export function planGoogleUrl(event: {
  title?: string | null;
  day?: string | null;
  window?: string | null;
  vibe?: string | null;
  area?: string | null;
  notes?: string | null;
}): string {
  const baseDate = nextDateForDayLabel(event.day ?? undefined);
  const [startHour, startMinute, endHour, endMinute] = parseWindow(event.window ?? undefined);
  const start = new Date(baseDate);
  start.setHours(startHour, startMinute, 0, 0);
  const end = new Date(baseDate);
  end.setHours(endHour, endMinute, 0, 0);

  const fmtUtc = (date: Date) =>
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;

  const url = new URL('https://calendar.google.com/calendar/render');
  url.searchParams.set('action', 'TEMPLATE');
  url.searchParams.set('text', event.title || 'Plan');
  url.searchParams.set('dates', `${fmtUtc(start)}/${fmtUtc(end)}`);

  const location = [event.vibe, event.area].filter(Boolean).join(' - ');
  if (location) {
    url.searchParams.set('location', location);
  }
  if (event.notes) {
    url.searchParams.set('details', event.notes);
  }
  url.searchParams.set('sf', 'true');
  url.searchParams.set('output', 'xml');
  return url.toString();
}
