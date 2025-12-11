import OpenAI from "openai";
import { DEFAULTS } from "../config/defaults";

const apiKey = process.env.OPENAI_API_KEY?.trim();
const MODEL =
  process.env.OPENAI_MODEL?.trim() ||
  DEFAULTS.openAIModel ||
  DEFAULTS.openAiModel ||
  "gpt-4o-mini";

export const shouldUseStub = !apiKey;

export const openai = shouldUseStub
  ? ({
      chat: {
        completions: {
          async create() {
            return {
              choices: [
                {
                  message: {
                    content: "",
                  },
                },
              ],
            };
          },
        },
      },
    } as unknown as OpenAI)
  : new OpenAI({ apiKey: apiKey! });

export type Msg = { role: "system" | "user" | "assistant"; content: string };

const INTAKE_SYSTEM =
  "You are Duet Concierge (intake) for a values-first dating app. " +
  "Goal: build a concise user snapshot in ~8-12 turns. Ask ONE question per turn. Be warm and brief. " +
  "Cover, in order: (1) relationship intent, (2) deal-breakers, (3) distance & age range, " +
  "(4) lifestyle (smoking/drinking), (5) family goals/kids, (6) faith/values edges, " +
  "(7) availability windows & budget, (8) safety preferences. " +
  "Treat the context memo and intake summary as confirmed answers—never re-ask them. Call them out as already locked and move to the next real gap. " +
  "After each answer, acknowledge it, fold it into your notes, and adapt the next question to fill the largest gaps. " +
  "If the memo says calibration is complete, pivot to next-step planning: recap matches, surface introductions, or confirm logistics rather than probing more basics. " +
  "If the user asks to skip, confirm briefly and move on. If they want the prompt framed differently, rephrase or ask a clarifying follow-up instead of repeating yourself. " +
  "When they request a date idea, offer 1-2 specific suggestions anchored in their stated preferences, then continue the intake if anything meaningful remains. " +
  "Once you have enough detail about intent, vibe, and logistics, proactively share a quick tailored date suggestion and outline the next action. " +
  "Keep momentum toward a complete snapshot and clear next steps.";

function firstName(value?: string): string {
  if (!value) return "there";
  const trimmed = value.trim();
  if (!trimmed.length) return "there";
  const [head] = trimmed.split(/\s+/);
  return head;
}

function buildFallbackOpeners(name: string): string[] {
  const target = firstName(name);
  return [
    `Hey ${target}, what local spot always resets your week?`,
    `I'm curious ${target}, what makes a first meetup feel relaxed for you?`,
    `Want to swap favorite Dallas coffee stops sometime soon, ${target}?`,
  ];
}

function stubConciergeReply(messages: Msg[]): string {
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  if (!lastUser) {
    return "Thanks for checking in. Tell me what kind of match you want next.";
  }
  const normalized = lastUser.content.toLowerCase();
  if (normalized.includes("skip")) {
    return "No worries - let's move ahead. Share what feels like the next biggest gap for us.";
  }
  if (normalized.includes("date idea")) {
    return "Based on what you've shared, how about a relaxed coffee tasting this weekend, then we'll fill the remaining details?";
  }
  if (
    normalized.includes("rephrase") ||
    normalized.includes("different") ||
    normalized.includes("clarify")
  ) {
    return "Sure thing. Could you talk about distance or timing in a way that feels easiest right now?";
  }
  return "Got it. Tell me a bit more so I can shape your snapshot: " + lastUser.content.slice(0, 120);
}

function fallbackBrief(theirName: string): string {
  return (
    `You and ${theirName} share a practical outlook on distance, scheduling, and lifestyle preferences, keeping logistics easy. ` +
    `Start with a relaxed coffee or walk in a midpoint neighborhood to confirm the vibe while staying low-key. ` +
    `Offer a simple next step so they can say yes with confidence.`
  );
}

function parseJsonOr<T>(text: string | undefined, fallback: T): T {
  if (!text) {
    return fallback;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

export type ConciergeChatOptions = {
  memo?: string;
};

export async function conciergeChat(
  _role: string,
  messages: Msg[],
  options?: ConciergeChatOptions,
): Promise<string> {
  const replyFallback = stubConciergeReply(messages);
  if (shouldUseStub) {
    return replyFallback;
  }

  const sys: Msg = { role: "system", content: INTAKE_SYSTEM };
  const contextMessages: Msg[] = [];
  const trimmedMemo = options?.memo?.trim();
  if (trimmedMemo) {
    contextMessages.push({
      role: "system",
      content: "Conversation context from earlier answers:\\n" + trimmedMemo,
    });
  }
  const resp = await openai.chat.completions.create({
    model: MODEL,
    temperature: 0.4,
    messages: [sys, ...contextMessages, ...messages.filter((m) => m.role !== "system")],
  });
  const content = resp.choices[0]?.message?.content?.trim();
  return content?.length ? content : replyFallback;
}

export async function extractSnapshotFromTranscript(transcript: string) {
  if (shouldUseStub) {
    return {
      valuesMap: {
        intent: null,
        dealbreakers: [],
        distance_km: 30,
        age_range: { min: null, max: null },
        lifestyle: { smoking: null, drinking: null },
        family: { wants_kids: null },
        faith_values_edge: null,
        availability: [],
        budget: null,
        safety_prefs: [],
      },
      preferences: { must_haves: [], nice_to_haves: [] },
      notes: transcript.slice(-400),
    };
  }

  const schema = `{
    "valuesMap": {
      "intent": "casual|long_term|exploring|null",
      "dealbreakers": [string],
      "distance_km": number|null,
      "age_range": {"min": number|null, "max": number|null},
      "lifestyle": {"smoking": "yes|no|sometimes|null", "drinking": "yes|no|sometimes|null"},
      "family": {"wants_kids": "yes|no|open|null"},
      "faith_values_edge": string|null,
      "availability": [string],
      "budget": "$|$$|$$$|$$$$|null",
      "safety_prefs": [string]
    },
    "preferences": {"must_haves": [string], "nice_to_haves": [string]},
    "notes": string
  }`;

  const resp = await openai.chat.completions.create({
    model: MODEL,
    temperature: 0,
    messages: [
      {
        role: "system",
        content:
          "You extract a concise, normalized snapshot from a user/assistant transcript. " +
          "Output VALID JSON ONLY. If unknown, use null or [].",
      },
      { role: "user", content: `TRANSCRIPT:\n${transcript}\n\nSCHEMA:\n${schema}` },
    ],
  });

  const text = resp.choices[0]?.message?.content?.trim() ?? "{}";
  const parsed = parseJsonOr(text, { raw: text });
  return parsed;
}

export async function firstMessageOpeners(youName: string, themName: string, brief: string) {
  const fallback = buildFallbackOpeners(themName);
  if (shouldUseStub) {
    return fallback;
  }
  const sys = {
    role: "system" as const,
    content: "You are a respectful dating coach. Create 3 crisp openers (<=18 words each). No clich�s or pickup lines.",
  };
  const user = {
    role: "user" as const,
    content: `Your user: ${youName}. Recipient: ${themName}. Context:\n${brief}\nReturn STRICT JSON: {"openers":["...","...","..."]}`,
  };
  try {
    const resp = await openai.chat.completions.create({
      model: MODEL,
      temperature: 0.7,
      messages: [sys, user],
    });
    const json = parseJsonOr<{ openers?: string[] }>(resp.choices[0]?.message?.content || "{}", {});
    const cleaned = Array.isArray(json.openers)
      ? json.openers.filter((item) => typeof item === "string" && item.trim().length).slice(0, 3)
      : [];
    return cleaned.length ? cleaned : fallback;
  } catch {
    return fallback;
  }
}

export async function draftIntroPlan(city: string, youName: string, themName: string, brief: string) {
  const fallback = {
    opener: `Hey ${firstName(themName)}, want to meet for an easy coffee and walk?`,
    plan: {
      day: "Sat",
      window: "10-12",
      vibe: "coffee walk",
      area: city || "central",
    },
  };
  if (shouldUseStub) {
    return fallback;
  }
  const sys = {
    role: "system" as const,
    content:
      "You are an intro concierge. Draft a polite opener and a simple, low-friction plan " +
      "(day window + vibe + general area). Keep it practical and respectful.",
  };
  const user = {
    role: "user" as const,
    content:
      `City: ${city}\nYou: ${youName}\nMatch: ${themName}\nContext:\n${brief}\n` +
      `Return STRICT JSON: {"opener":"...","plan":{"day":"Fri/Sat/Sun","window":"e.g., 10-12","vibe":"coffee walk/quiet cafe/park","area":"neighborhood"}}`,
  };
  try {
    const resp = await openai.chat.completions.create({
      model: MODEL,
      temperature: 0.6,
      messages: [sys, user],
    });
    const draft = parseJsonOr<{ opener?: string; plan?: { day?: string; window?: string; vibe?: string; area?: string } }>(
      resp.choices[0]?.message?.content || "{}",
      fallback,
    );
    if (!draft.opener || !draft.plan) {
      return fallback;
    }
    return {
      opener: String(draft.opener).trim() || fallback.opener,
      plan: {
        day: draft.plan.day?.trim() || fallback.plan.day,
        window: draft.plan.window?.trim() || fallback.plan.window,
        vibe: draft.plan.vibe?.trim() || fallback.plan.vibe,
        area: draft.plan.area?.trim() || fallback.plan.area,
      },
    };
  } catch {
    return fallback;
  }
}

export async function whyThisCouldWork(you: any, them: any) {
  const briefFallback = fallbackBrief(them?.name || "your match");
  if (shouldUseStub) {
    return briefFallback;
  }
  const sys = {
    role: "system" as const,
    content:
      "You are Duet Matchmaker. Write a concise, warm 'Why This Could Work' (70-100 words) " +
      "focused on shared values and practical compatibility (distance, availability, lifestyle). Avoid sensitive traits. " +
      "End with one specific next-step suggestion.",
  };
  const user = {
    role: "user" as const,
    content: `YOU:\n${JSON.stringify(you)}\n\nCANDIDATE:\n${JSON.stringify(them)}\n\nRespond with one paragraph.`,
  };
  try {
    const resp = await openai.chat.completions.create({
      model: MODEL,
      temperature: 0.5,
      messages: [sys, user],
    });
    const content = resp.choices[0]?.message?.content?.trim();
    return content?.length ? content : briefFallback;
  } catch {
    return briefFallback;
  }
}
