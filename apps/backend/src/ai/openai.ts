import { DEFAULTS } from "../config/defaults";
import {
  createResponse,
  getOpenAIClient,
  getResponseOutputText,
  parseResponseJson,
  shouldUseStub as shouldUseStubCheck,
  toResponseInput,
} from "./responsesClient";

const MODEL =
  process.env.OPENAI_MODEL?.trim() ||
  DEFAULTS.openAIModel ||
  DEFAULTS.openAiModel ||
  "gpt-5.2";

export const openai = getOpenAIClient();
export const shouldUseStub = shouldUseStubCheck;

export type Msg = { role: "system" | "user" | "assistant"; content: string };

const INTAKE_SYSTEM =
  "You are Duet Concierge (intake) for a values-first dating app. " +
  "Goal: build a concise user snapshot in ~8-12 turns. Ask ONE question per turn. Be warm and brief. " +
  "Cover, in order: (1) relationship intent, (2) deal-breakers, (3) distance & age range, " +
  "(4) lifestyle (smoking/drinking), (5) family goals/kids, (6) faith/values edges, " +
  "(7) availability windows & budget, (8) safety preferences. " +
  "Treat the context memo and intake summary as confirmed answers-never re-ask them. Call them out as already locked and move to the next real gap. " +
  "After each answer, acknowledge it, fold it into your notes, and adapt the next question to fill the largest gaps. " +
  "If the memo says calibration is complete, pivot to next-step planning: recap matches, surface introductions, or confirm logistics rather than probing more basics. " +
  "If the user asks to skip, confirm briefly and move on. If they want the prompt framed differently, rephrase or ask a clarifying follow-up instead of repeating yourself. " +
  "When they request a date idea, offer 1-2 specific suggestions anchored in their stated preferences, then continue the intake if anything meaningful remains. " +
  "Once you have enough detail about intent, vibe, and logistics, proactively share a quick tailored date suggestion and outline the next action. " +
  "Keep momentum toward a complete snapshot and clear next steps.";

const SNAPSHOT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["valuesMap", "preferences", "notes"],
  properties: {
    valuesMap: {
      type: "object",
      additionalProperties: false,
      required: [
        "intent",
        "dealbreakers",
        "distance_km",
        "age_range",
        "lifestyle",
        "family",
        "faith_values_edge",
        "availability",
        "budget",
        "safety_prefs",
      ],
      properties: {
        intent: { type: ["string", "null"] },
        dealbreakers: { type: "array", items: { type: "string" } },
        distance_km: { type: ["number", "null"] },
        age_range: {
          type: "object",
          additionalProperties: false,
          required: ["min", "max"],
          properties: {
            min: { type: ["number", "null"] },
            max: { type: ["number", "null"] },
          },
        },
        lifestyle: {
          type: "object",
          additionalProperties: false,
          required: ["smoking", "drinking"],
          properties: {
            smoking: { type: ["string", "null"] },
            drinking: { type: ["string", "null"] },
          },
        },
        family: {
          type: "object",
          additionalProperties: false,
          required: ["wants_kids"],
          properties: {
            wants_kids: { type: ["string", "null"] },
          },
        },
        faith_values_edge: { type: ["string", "null"] },
        availability: { type: "array", items: { type: "string" } },
        budget: { type: ["string", "null"] },
        safety_prefs: { type: "array", items: { type: "string" } },
      },
    },
    preferences: {
      type: "object",
      additionalProperties: false,
      required: ["must_haves", "nice_to_haves"],
      properties: {
        must_haves: { type: "array", items: { type: "string" } },
        nice_to_haves: { type: "array", items: { type: "string" } },
      },
    },
    notes: { type: "string" },
  },
} as const;

const OPENERS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["openers"],
  properties: {
    openers: {
      type: "array",
      minItems: 1,
      maxItems: 3,
      items: { type: "string" },
    },
  },
} as const;

const INTRO_PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["opener", "plan"],
  properties: {
    opener: { type: "string" },
    plan: {
      type: "object",
      additionalProperties: false,
      required: ["day", "window", "vibe", "area"],
      properties: {
        day: { type: "string" },
        window: { type: "string" },
        vibe: { type: "string" },
        area: { type: "string" },
      },
    },
  },
} as const;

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

function parseJsonOr<T>(value: string | null | undefined, fallback: T): T {
  if (!value) {
    return fallback;
  }
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export type ConciergeChatOptions = {
  memo?: string;
};

function toInputMessages(messages: Msg[], contextMemo?: string): Array<{ role: "system" | "user" | "assistant"; content: string }> {
  const sys: Msg = { role: "system", content: INTAKE_SYSTEM };
  const normalized = messages.filter((message) => message.role !== "system");
  const contextMessages: Msg[] = [];
  const trimmedMemo = contextMemo?.trim();
  if (trimmedMemo) {
    contextMessages.push({
      role: "system",
      content: "Conversation context from earlier answers:\n" + trimmedMemo,
    });
  }
  return [sys, ...contextMessages, ...normalized];
}

export async function conciergeChat(
  _role: string,
  messages: Msg[],
  options?: ConciergeChatOptions,
): Promise<string> {
  const replyFallback = stubConciergeReply(messages);
  if (shouldUseStub()) {
    return replyFallback;
  }

  try {
    const response = await createResponse({
      tag: "concierge_chat",
      model: MODEL,
      temperature: 0.4,
      input: toResponseInput(toInputMessages(messages, options?.memo)),
    });
    const content = getResponseOutputText(response);
    return content.length ? content : replyFallback;
  } catch {
    return replyFallback;
  }
}

export async function extractSnapshotFromTranscript(transcript: string) {
  if (shouldUseStub()) {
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

  try {
    const response = await createResponse({
      tag: "extract_snapshot",
      model: MODEL,
      temperature: 0,
      jsonSchema: {
        name: "intake_snapshot",
        schema: SNAPSHOT_SCHEMA as unknown as Record<string, unknown>,
      },
      input: toResponseInput([
        {
          role: "system",
          content:
            "You extract a concise, normalized snapshot from a user/assistant transcript. " +
            "If unknown, use null or [].",
        },
        {
          role: "user",
          content: `TRANSCRIPT:\n${transcript}`,
        },
      ]),
    });

    const parsed = parseResponseJson<Record<string, unknown>>(response);
    if (parsed) {
      return parsed;
    }
    const raw = getResponseOutputText(response);
    return parseJsonOr(raw, { raw: raw || "{}" });
  } catch {
    return {
      valuesMap: {
        intent: null,
        dealbreakers: [],
        distance_km: null,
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
}

export async function firstMessageOpeners(youName: string, themName: string, brief: string) {
  const fallback = buildFallbackOpeners(themName);
  if (shouldUseStub()) {
    return fallback;
  }
  try {
    const response = await createResponse({
      tag: "first_message_openers",
      model: MODEL,
      temperature: 0.7,
      jsonSchema: {
        name: "first_message_openers",
        schema: OPENERS_SCHEMA as unknown as Record<string, unknown>,
      },
      input: toResponseInput([
        {
          role: "system",
          content: "You are a respectful dating coach. Create 3 crisp openers (<=18 words each). No cliches or pickup lines.",
        },
        {
          role: "user",
          content: `Your user: ${youName}. Recipient: ${themName}. Context:\n${brief}`,
        },
      ]),
    });
    const json = parseResponseJson<{ openers?: string[] }>(response) ?? {};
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
  if (shouldUseStub()) {
    return fallback;
  }
  try {
    const response = await createResponse({
      tag: "draft_intro_plan",
      model: MODEL,
      temperature: 0.6,
      jsonSchema: {
        name: "intro_plan",
        schema: INTRO_PLAN_SCHEMA as unknown as Record<string, unknown>,
      },
      input: toResponseInput([
        {
          role: "system",
          content:
            "You are an intro concierge. Draft a polite opener and a simple, low-friction plan " +
            "(day window + vibe + general area). Keep it practical and respectful.",
        },
        {
          role: "user",
          content: `City: ${city}\nYou: ${youName}\nMatch: ${themName}\nContext:\n${brief}`,
        },
      ]),
    });
    const draft = parseResponseJson<{ opener?: string; plan?: { day?: string; window?: string; vibe?: string; area?: string } }>(
      response,
    );
    if (!draft?.opener || !draft.plan) {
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
  if (shouldUseStub()) {
    return briefFallback;
  }
  try {
    const response = await createResponse({
      tag: "why_this_could_work",
      model: MODEL,
      temperature: 0.5,
      input: toResponseInput([
        {
          role: "system",
          content:
            "You are Duet Matchmaker. Write a concise, warm 'Why This Could Work' (70-100 words) " +
            "focused on shared values and practical compatibility (distance, availability, lifestyle). Avoid sensitive traits. " +
            "End with one specific next-step suggestion.",
        },
        {
          role: "user",
          content: `YOU:\n${JSON.stringify(you)}\n\nCANDIDATE:\n${JSON.stringify(them)}\n\nRespond with one paragraph.`,
        },
      ]),
    });

    const content = getResponseOutputText(response);
    return content.length ? content : briefFallback;
  } catch {
    return briefFallback;
  }
}
