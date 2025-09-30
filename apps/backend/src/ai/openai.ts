import OpenAI from "openai";
import { DEFAULTS } from "../config/defaults";

const apiKey = process.env.OPENAI_API_KEY?.trim();
const shouldUseStub = !apiKey;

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

const MODEL =
  (process.env.OPENAI_MODEL && process.env.OPENAI_MODEL.trim()) ||
  ((DEFAULTS as any).openAIModel && String((DEFAULTS as any).openAIModel)) ||
  ((DEFAULTS as any).openAiModel && String((DEFAULTS as any).openAiModel)) ||
  "gpt-4o-mini";

export type Msg = { role: "system" | "user" | "assistant"; content: string };

const INTAKE_SYSTEM =
  "You are Duet Concierge (intake) for a values-first dating app. " +
  "Goal: build a concise user snapshot in ~8–12 turns. Ask ONE question per turn. Be warm and brief. " +
  "Cover, in order: (1) relationship intent, (2) deal-breakers, (3) distance & age range, " +
  "(4) lifestyle (smoking/drinking), (5) family goals/kids, (6) faith/values edges, " +
  "(7) availability windows & budget, (8) safety preferences. " +
  "After each answer, acknowledge shortly and ask the next most useful question. " +
  "If the user shares prior intake answers, acknowledge them and skip straight to uncovered topics or clarifications. " +
  "Keep momentum toward a complete snapshot.";

export async function conciergeChat(
  _role: string,
  messages: Msg[],
): Promise<string> {
  const sys: Msg = { role: "system", content: INTAKE_SYSTEM };
  const resp = await openai.chat.completions.create({
    model: MODEL,
    temperature: 0.4,
    messages: [sys, ...messages.filter((m) => m.role !== "system")],
  });
  return resp.choices[0]?.message?.content?.trim() ?? "";
}

export async function extractSnapshotFromTranscript(transcript: string) {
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
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export async function whyThisCouldWork(you: any, them: any) {
  const sys = {
    role: "system" as const,
    content:
      "You are Duet Matchmaker. Write a concise, warm 'Why This Could Work' (70–100 words) " +
      "focused on shared values and practical compatibility (distance, availability, lifestyle). Avoid sensitive traits. " +
      "End with one specific next-step suggestion.",
  };
  const user = {
    role: "user" as const,
    content: `YOU:\n${JSON.stringify(you)}\n\nCANDIDATE:\n${JSON.stringify(them)}\n\nRespond with one paragraph.`,
  };
  const resp = await openai.chat.completions.create({
    model: MODEL,
    temperature: 0.5,
    messages: [sys, user],
  });
  return resp.choices[0]?.message?.content?.trim() || "";
}

export async function firstMessageOpeners(youName: string, themName: string, brief: string) {
  const sys = {
    role: "system" as const,
    content: "You are a respectful dating coach. Create 3 crisp openers (<=18 words each). No clichés or pickup lines.",
  };
  const user = {
    role: "user" as const,
    content: `Your user: ${youName}. Recipient: ${themName}. Context:\n${brief}\nReturn STRICT JSON: {"openers":["...","...","..."]}`,
  };
  const resp = await openai.chat.completions.create({
    model: MODEL,
    temperature: 0.7,
    messages: [sys, user],
  });
  try {
    const text = resp.choices[0]?.message?.content || "{}";
    const json = JSON.parse(text);
    return Array.isArray(json.openers) ? json.openers.slice(0, 3) : [];
  } catch {
    return [];
  }
}

export async function draftIntroPlan(city: string, youName: string, themName: string, brief: string) {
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
      `Return STRICT JSON: {"opener":"...","plan":{"day":"Fri/Sat/Sun","window":"e.g., 10–12","vibe":"coffee walk/quiet cafe/park","area":"neighborhood"}}`,
  };
  const resp = await openai.chat.completions.create({
    model: MODEL,
    temperature: 0.6,
    messages: [sys, user],
  });
  try {
    const text = resp.choices[0]?.message?.content || "{}";
    return JSON.parse(text);
  } catch {
    return { opener: `Want to meet for a quick coffee?`, plan: { day: "Sat", window: "10–12", vibe: "coffee walk", area: "central" } };
  }
}
