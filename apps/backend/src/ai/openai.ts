// apps/backend/src/ai/openai.ts
import OpenAI from "openai";

import { DEFAULTS } from "../config/defaults";
import { loadCandidateSnapshots } from "../match/candidateRepository";
import {
  rankCandidates,
  type CandidateSnapshot,
  type MatchContext,
} from "../match/matchingEngine";

const apiKey = process.env.OPENAI_API_KEY;
const shouldUseStub = process.env.NODE_ENV === "test" || !apiKey;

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

const INTAKE_SYSTEM = [
  "You are Duet Concierge (intake) for a values-first dating app.",
  "Goal: build a concise user snapshot in ~8-12 turns.",
  "Ask ONE question per turn. Be warm and brief.",
  "Cover, in order of usefulness: (1) relationship intent, (2) deal-breakers, (3) distance & age range,",
  "(4) lifestyle basics (smoking/drinking), (5) family goals/kids, (6) faith/values edges,",
  "(7) availability windows & budget, (8) safety preferences.",
  "After each answer, acknowledge shortly and ask the next most useful question.",
  "Do not chat aimlessly; keep momentum toward a complete snapshot.",
].join(" ");

type Msg = { role: "system" | "user" | "assistant"; content: string };

export type MatchRecommendation = {
  summary: string;
  matches: Array<{
    candidate: CandidateSnapshot;
    sharedValues: string[];
    whyItWorks: string;
    conversationStarter: string;
    headline?: string | null;
  }>;
};

/** Main intake chat */
export async function conciergeChat(
  _role: string,
  messages: Array<Omit<Msg, "role"> & { role: "user" | "assistant" }>,
) {
  const sys: Msg = { role: "system", content: INTAKE_SYSTEM };
  const resp = await openai.chat.completions.create({
    model: DEFAULTS.openAIModel,
    temperature: 0.4,
    messages: [sys, ...messages],
  });
  return resp.choices[0]?.message?.content ?? "";
}

/** Transcript -> normalized Values Map JSON */
export async function extractSnapshotFromTranscript(transcript: string) {
  const schema = `
Return STRICT JSON with keys:
{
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
  "preferences": { "must_haves": [string], "nice_to_haves": [string] },
  "notes": string
}`;

  const resp = await openai.chat.completions.create({
    model: DEFAULTS.openAIModel,
    temperature: 0,
    messages: [
      {
        role: "system",
        content:
          "You extract a concise, normalized snapshot from a user/assistant transcript. " +
          "Output VALID JSON ONLY. If unknown, use null or [].",
      },
      {
        role: "user",
        content: `TRANSCRIPT:\n${transcript}\n\nSCHEMA:\n${schema}`,
      },
    ],
  });

  const text = resp.choices[0]?.message?.content?.trim() ?? "{}";
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return [];
}

function parseLifestyle(value: unknown): MatchContext["lifestyle"] {
  if (typeof value !== "object" || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const smoking = typeof record.smoking === "string" ? (record.smoking as any) : undefined;
  const drinking = typeof record.drinking === "string" ? (record.drinking as any) : undefined;
  const wantsKids = typeof record.wants_kids === "string" ? (record.wants_kids as any) : undefined;
  return { smoking, drinking, wantsKids };
}

function buildMatchContext(snapshot: any): {
  context: MatchContext;
  preferenceValues: string[];
  preferenceInterests: string[];
} {
  const valuesMap = snapshot?.valuesMap ?? {};
  const preferences = snapshot?.preferences ?? {};

  const preferenceValues = [
    ...toStringArray(preferences.must_haves),
    ...toStringArray(preferences.nice_to_haves),
  ];

  const preferenceInterests = toStringArray(valuesMap.interests);

  const ageRangeRaw = valuesMap.age_range ?? {};
  const ageRange =
    typeof ageRangeRaw === "object" && ageRangeRaw !== null
      ? {
          min: typeof ageRangeRaw.min === "number" ? ageRangeRaw.min : null,
          max: typeof ageRangeRaw.max === "number" ? ageRangeRaw.max : null,
        }
      : undefined;

  const context: MatchContext = {
    intent: typeof valuesMap.intent === "string" ? valuesMap.intent : undefined,
    dealbreakers: toStringArray(valuesMap.dealbreakers),
    ageRange,
    maxDistanceKm: typeof valuesMap.distance_km === "number" ? valuesMap.distance_km : undefined,
    lifestyle: parseLifestyle(valuesMap.lifestyle),
    values: preferenceValues,
    interests: preferenceInterests,
  };

  return { context, preferenceValues, preferenceInterests };
}

function buildConversationStarter(
  candidate: CandidateSnapshot,
  preferenceInterests: string[],
): string {
  const firstName = candidate.name.split(" ")[0] ?? candidate.name;
  const overlap = candidate.interests.filter((interest) => preferenceInterests.includes(interest));
  if (overlap.length > 0) {
    return `Start with ${overlap[0]}�you both mentioned it.`;
  }
  if (candidate.interests.length > 0) {
    return `Ask ${firstName} about ${candidate.interests[0]} to get the convo going.`;
  }
  if (candidate.readyFor?.length) {
    return `Share what you are ready for around ${candidate.readyFor[0]} and invite ${firstName}'s take.`;
  }
  if (candidate.tagline) {
    return `Reflect back their vibe: "${candidate.tagline}" and ask what that looks like lately.`;
  }
  return `Ask ${firstName} what they are most excited about this month.`;
}

/**
 * Recommend concrete candidates + explainers + conversation starters using deterministic data.
 */
export async function generateMatchRecommendations(
  snapshot: unknown,
  limit = 3,
): Promise<MatchRecommendation> {
  const { context, preferenceValues, preferenceInterests } = buildMatchContext(snapshot ?? {});
  const candidates = await loadCandidateSnapshots(limit * 5);

  const ranked = rankCandidates(candidates, context, limit);

  const matches = ranked.map((result) => {
    const candidate = result.candidate;
    const sharedValues = candidate.values
      .filter((value) => preferenceValues.includes(value))
      .slice(0, 3);
    const whyItWorks =
      result.reasons.join(" ").trim() || "Strong alignment with your stated intent and core values.";
    const conversationStarter = buildConversationStarter(candidate, preferenceInterests);

    return {
      candidate,
      sharedValues: sharedValues.length ? sharedValues : candidate.values.slice(0, 3),
      whyItWorks,
      conversationStarter,
      headline: candidate.tagline,
    };
  });

  const summaryParts: string[] = [];
  if (context.intent) summaryParts.push(`${context.intent.replace(/_/g, " ")} intent`);
  if (context.dealbreakers?.length) summaryParts.push("dealbreakers");
  if (preferenceValues.length) summaryParts.push("values focus");

  const summary = summaryParts.length
    ? `Based on your ${summaryParts.join(", ")}, here are matches we recommend next.`
    : "Here are matches we recommend based on your intake details.";

  return { summary, matches };
}
