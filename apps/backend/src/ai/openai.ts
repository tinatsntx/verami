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
