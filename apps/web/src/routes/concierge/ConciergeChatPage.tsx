import { useEffect, useMemo, useRef, useState } from "react";

import {
  completeConciergeIntake,
  sendConciergeReply,
  startConciergeIntake,
} from "../../api/concierge";
import { HttpError } from "../../api/http";
import { useIntakeWizard } from "../../hooks/useIntakeWizard";

type ChatRole = "user" | "assistant";

type ChatMessage = {
  id: string;
  role: ChatRole;
  text: string;
};

type Snapshot = Record<string, unknown>;

const INTRO_COPY = `Tell us about you and what you want from partnership. The concierge will guide the
conversation, gather the highlights, and distill a profile snapshot ready for matching.`;

const KM_PER_MILE = 1.60934;
type IntakeSummarySource = {
  basics?: {
    relationshipIntent?: 'long_term' | 'casual' | 'exploring' | null;
  } | null;
  location?: {
    city?: string | null;
    willingToTravelKm?: number | null;
    availability?: {
      typicalWeek?: string[] | null;
      timezone?: string | null;
      budget?: '$' | '$$' | '$$$' | '$$$$' | null;
    } | null;
  } | null;
  preferences?: {
    ageMin?: number | null;
    ageMax?: number | null;
    values?: string[] | null;
    interests?: string[] | null;
  } | null;
  dealbreakers?: {
    mustNot?: string[] | null;
    lifestyle?: {
      smoking?: 'yes' | 'no' | 'sometimes' | null;
      drinking?: 'yes' | 'no' | 'sometimes' | null;
      wantsKids?: 'yes' | 'no' | 'open' | null;
    } | null;
    safety?: string[] | null;
  } | null;
  review?: {
    notesForMatchmaker?: string | null;
  } | null;
};

function formatList(values: unknown): string | null {
  if (!Array.isArray(values)) return null;
  const filtered = values
    .map((value) => (typeof value === 'string' ? value.trim() : ''))
    .filter((value) => value.length);
  return filtered.length ? filtered.join(', ') : null;
}

function formatIntent(intent: 'long_term' | 'casual' | 'exploring' | null | undefined) {
  switch (intent) {
    case 'long_term':
      return 'Serious, long-term partnership';
    case 'casual':
      return 'Casual connection';
    case 'exploring':
      return 'Open to exploring';
    default:
      return null;
  }
}

function formatLifestyleState(value: 'yes' | 'no' | 'sometimes' | null | undefined) {
  switch (value) {
    case 'yes':
      return 'yes';
    case 'no':
      return 'no';
    case 'sometimes':
      return 'sometimes';
    default:
      return null;
  }
}

function formatWantsKids(value: 'yes' | 'no' | 'open' | null | undefined) {
  switch (value) {
    case 'yes':
      return 'yes';
    case 'no':
      return 'no';
    case 'open':
      return 'open to kids';
    default:
      return null;
  }
}

function formatBudget(value: '$' | '$$' | '$$$' | '$$$$' | null | undefined) {
  switch (value) {
    case '$':
      return '$ (coffee / casual dates)';
    case '$$':
      return '$$ (dinners & experiences)';
    case '$$$':
      return '$$$ (premium evenings)';
    case '$$$$':
      return '$$$$ (luxe outings)';
    default:
      return null;
  }
}

function formatIntakeSummary(source?: IntakeSummarySource | null): string {
  if (!source) return '';
  const lines: string[] = [];

  const intent = formatIntent(source.basics?.relationshipIntent ?? null);
  if (intent) {
    lines.push('Intent: ' + intent + '.');
  }

  const dealbreakers = formatList(source.dealbreakers?.mustNot ?? null);
  if (dealbreakers) {
    lines.push('Deal-breakers: ' + dealbreakers + '.');
  }

  const smoking = formatLifestyleState(source.dealbreakers?.lifestyle?.smoking ?? null);
  const drinking = formatLifestyleState(source.dealbreakers?.lifestyle?.drinking ?? null);
  const wantsKids = formatWantsKids(source.dealbreakers?.lifestyle?.wantsKids ?? null);
  const lifestyleParts = [
    smoking ? 'smoking: ' + smoking : null,
    drinking ? 'drinking: ' + drinking : null,
    wantsKids ? 'family goals: ' + wantsKids : null,
  ].filter((item): item is string => Boolean(item));
  if (lifestyleParts.length) {
    lines.push('Lifestyle: ' + lifestyleParts.join(', ') + '.');
  }

  const safetyPrefs = formatList(source.dealbreakers?.safety ?? null);
  if (safetyPrefs) {
    lines.push('Safety preferences: ' + safetyPrefs + '.');
  }

  const city = typeof source.location?.city === 'string' && source.location.city.trim().length ? source.location.city.trim() : null;
  if (city) {
    lines.push('Based in: ' + city + '.');
  }

  const distanceKm = typeof source.location?.willingToTravelKm === 'number' ? source.location.willingToTravelKm : null;
  if (distanceKm !== null) {
    const miles = Math.round(distanceKm / KM_PER_MILE);
    lines.push('Travel radius: up to ' + miles + ' miles (' + distanceKm + ' km).');
  }

  const ageMin = typeof source.preferences?.ageMin === 'number' ? source.preferences.ageMin : null;
  const ageMax = typeof source.preferences?.ageMax === 'number' ? source.preferences.ageMax : null;
  if (ageMin !== null || ageMax !== null) {
    const parts = [
      ageMin !== null ? 'min ' + ageMin : null,
      ageMax !== null ? 'max ' + ageMax : null,
    ].filter((item): item is string => Boolean(item));
    lines.push('Preferred age range: ' + parts.join(', ') + '.');
  }

  const values = formatList(source.preferences?.values ?? null);
  if (values) {
    lines.push('Values focus: ' + values + '.');
  }

  const interests = formatList(source.preferences?.interests ?? null);
  if (interests) {
    lines.push('Interests: ' + interests + '.');
  }

  const availability = formatList(source.location?.availability?.typicalWeek ?? null);
  if (availability) {
    lines.push('Availability: ' + availability + '.');
  }

  const timezone = typeof source.location?.availability?.timezone === 'string' && source.location.availability?.timezone.trim().length
    ? source.location.availability.timezone.trim()
    : null;
  if (timezone) {
    lines.push('Timezone: ' + timezone + '.');
  }

  const budget = formatBudget(source.location?.availability?.budget ?? null);
  if (budget) {
    lines.push('Typical date spend: ' + budget + '.');
  }

  const notes = typeof source.review?.notesForMatchmaker === 'string' && source.review.notesForMatchmaker.trim().length
    ? source.review.notesForMatchmaker.trim()
    : null;
  if (notes) {
    lines.push('Extra notes: ' + notes);
  }

  return lines.join("\n");


}


function MessageBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === "user";
  return (
    <div
      className={`max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${
        isUser ? "self-end bg-indigo-600 text-white" : "self-start bg-slate-100 text-slate-900"
      }`}
    >
      {message.text}
    </div>
  );
}

function SnapshotPreview({ snapshot }: { snapshot: Snapshot }) {
  const entries = useMemo(() => Object.entries(snapshot), [snapshot]);
  if (!entries.length) {
    return null;
  }

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-slate-800">Snapshot</h3>
      <dl className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm">
        {entries.map(([key, value]) => (
          <div key={key}>
            <dt className="text-xs uppercase tracking-wide text-slate-500">{key}</dt>
            <dd className="break-words">{typeof value === "string" ? value : JSON.stringify(value)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function ConciergeChatPage() {
  const [name, setName] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const { draft, submitResult } = useIntakeWizard();

  const intakeSummary = useMemo(() => formatIntakeSummary(submitResult?.submission ?? draft), [submitResult?.submission, draft]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const resetSession = () => {
    setMessages([]);
    setSessionId(null);
    setSnapshot(null);
    setInput("");
    setError(null);
  };

  const pushMessage = (role: ChatRole, text: string) => {
    setMessages((prev) => [...prev, { id: `${Date.now()}-${prev.length}`, role, text }]);
  };

  const begin = async () => {
    if (!name.trim()) {
      setError("Share your name so the concierge can greet you.");
      return;
    }
    setBusy(true);
    setError(null);
    setSnapshot(null);
    setMessages([]);
    try {
      const { sessionId: newSessionId, reply } = await startConciergeIntake(name.trim(), intakeSummary || undefined);
      setSessionId(newSessionId);
      if (reply) {
        pushMessage("assistant", reply);
      }
    } catch (err) {
      const message = err instanceof HttpError ? `Request failed (${err.response.status}).` : String(err);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!sessionId || !input.trim()) return;
    const text = input.trim();
    setInput("");
    pushMessage("user", text);
    setBusy(true);
    setError(null);
    try {
      const reply = await sendConciergeReply(sessionId, text);
      if (reply) {
        pushMessage("assistant", reply);
      }
    } catch (err) {
      const message = err instanceof HttpError ? `Request failed (${err.response.status}).` : String(err);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!sessionId) return;
    setBusy(true);
    setError(null);
    try {
      const result = await completeConciergeIntake(sessionId);
      setSnapshot(result);
      pushMessage("assistant", "Thanks! Snapshot locked. Ready for matching next.");
    } catch (err) {
      const message = err instanceof HttpError ? `Request failed (${err.response.status}).` : String(err);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-10">
        <div className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-widest text-indigo-500">Concierge</p>
          <h1 className="text-3xl font-semibold text-slate-900">Concierge Intake Chat</h1>
          <p className="max-w-2xl text-base text-slate-600">{INTRO_COPY}</p>
        </div>

        {!sessionId ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col gap-4">
              <label className="text-sm font-medium text-slate-700" htmlFor="concierge-name">
                Your name
              </label>
              <input
                id="concierge-name"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base focus:border-indigo-500 focus:outline-none"
                placeholder="How should the concierge greet you?"
                value={name}
                onChange={(event) => setName(event.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                onClick={begin}
                disabled={busy}
              >
                {busy ? "Starting…" : "Begin"}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="text-sm text-slate-500">Session {sessionId.slice(0, 8)}</div>
                  <button
                    type="button"
                    className="text-sm font-medium text-indigo-600 hover:text-indigo-500"
                    onClick={resetSession}
                    disabled={busy}
                  >
                    Start over
                  </button>
                </div>
                <div className="flex max-h-[360px] flex-col gap-3 overflow-y-auto pr-2">
                  {messages.map((message) => (
                    <MessageBubble key={message.id} message={message} />
                  ))}
                  <div ref={chatEndRef} />
                </div>
                <div className="flex flex-col gap-3">
                  <label className="text-sm font-medium text-slate-700" htmlFor="concierge-reply">
                    Your reply
                  </label>
                  <div className="flex flex-col gap-3 md:flex-row md:items-center">
                    <input
                      id="concierge-reply"
                      className="flex-1 rounded-xl border border-slate-300 px-4 py-3 text-base focus:border-indigo-500 focus:outline-none"
                      placeholder="Share details, ask for clarity, or guide the chat."
                      value={input}
                      onChange={(event) => setInput(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          send();
                        }
                      }}
                      disabled={busy}
                    />
                    <button
                      type="button"
                      className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                      onClick={send}
                      disabled={busy || !input.trim()}
                    >
                      Send
                    </button>
                  </div>
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <button
                      type="button"
                      className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                      onClick={finish}
                      disabled={busy}
                    >
                      Finish & Build Snapshot
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {snapshot ? <SnapshotPreview snapshot={snapshot} /> : null}
          </div>
        )}

        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}
      </main>
    </div>
  );
}
