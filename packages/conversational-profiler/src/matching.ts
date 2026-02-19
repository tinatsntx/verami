import { createJsonResponse, getResponseOutputText } from "./openaiClient";

export type RelationshipStatus =
  | "single_not_dating"
  | "single_casual"
  | "single_serious"
  | "situationship"
  | "recently_ended"
  | "other";

export interface VeramiIntake {
  userId: string;
  age?: number;
  location?: string;
  relationshipStatus?: RelationshipStatus;
  relationshipGoal12Months?: string[];
  emotionalAvailability?: number;
  datingBandwidth?: string;
  datingAppsExperience?: string;
  relationshipWork?: string[];
  selfPatternReflection?: string;
  growthAreas?: string[];
  partnerValues?: string[];
  dealbreakers?: string[];
  paceOfDating?: string;
  aiComfortMatrix?: Record<string, string>;
  postDateNudges?: string;
  productNonNegotiable?: string;
  definitionOfSuccess?: string;
  visionOfPartnership?: string;
  doneTolerating?: string;
  workingOnInSelf?: string;
}

export type CompatibilityLabel = "great" | "good" | "mixed" | "poor" | "blocked";

export interface CompatibilityResult {
  score: number;
  label: CompatibilityLabel;
  summary: string;
  reasonsPositive: string[];
  reasonsNegative: string[];
  hardBlockers: string[];
  suggestedConversationTopics: string[];
  riskFlags: string[];
}

export function computeCompatibilityScore(a: VeramiIntake, b: VeramiIntake): CompatibilityResult {
  const hardBlockers: string[] = [];

  const goalsA = a.relationshipGoal12Months || [];
  const goalsB = b.relationshipGoal12Months || [];

  const wantsSeriousA = goalsA.some(
    (g) =>
      g.toLowerCase().includes("long-term") ||
      g.toLowerCase().includes("committed") ||
      g.toLowerCase().includes("serious")
  );
  const wantsSeriousB = goalsB.some(
    (g) =>
      g.toLowerCase().includes("long-term") ||
      g.toLowerCase().includes("committed") ||
      g.toLowerCase().includes("serious")
  );

  const wantsCasualA = goalsA.some((g) => g.toLowerCase().includes("casual"));
  const wantsCasualB = goalsB.some((g) => g.toLowerCase().includes("casual"));

  if (wantsSeriousA && wantsCasualB) {
    hardBlockers.push(
      "User A wants a serious, long-term relationship while User B is looking for something casual."
    );
  }
  if (wantsSeriousB && wantsCasualA) {
    hardBlockers.push(
      "User B wants a serious, long-term relationship while User A is looking for something casual."
    );
  }

  const dealbreakersA = new Set((a.dealbreakers || []).map((d) => d.toLowerCase()));
  const dealbreakersB = new Set((b.dealbreakers || []).map((d) => d.toLowerCase()));

  dealbreakersA.delete("i don't really know my dealbreakers yet");
  dealbreakersB.delete("i don't really know my dealbreakers yet");

  if (dealbreakersA.size >= 4 && dealbreakersB.size <= 1) {
    hardBlockers.push(
      "User A has many hard dealbreakers while User B has very few, which may create friction."
    );
  }
  if (dealbreakersB.size >= 4 && dealbreakersA.size <= 1) {
    hardBlockers.push(
      "User B has many hard dealbreakers while User A has very few, which may create friction."
    );
  }

  let goalsAlignmentScore = 0;
  if (wantsSeriousA && wantsSeriousB) {
    goalsAlignmentScore = 25;
  } else if (!wantsSeriousA && !wantsSeriousB && (wantsCasualA || wantsCasualB)) {
    goalsAlignmentScore = 20;
  } else {
    goalsAlignmentScore = 10;
  }

  const valuesA = new Set((a.partnerValues || []).map((v) => v.toLowerCase()));
  const valuesB = new Set((b.partnerValues || []).map((v) => v.toLowerCase()));
  let sharedValues = 0;
  valuesA.forEach((v) => {
    if (valuesB.has(v)) sharedValues += 1;
  });

  let valuesAlignmentScore = 0;
  if (sharedValues >= 4) {
    valuesAlignmentScore = 35;
  } else if (sharedValues >= 2) {
    valuesAlignmentScore = 25;
  } else if (sharedValues === 1) {
    valuesAlignmentScore = 15;
  } else {
    valuesAlignmentScore = 8;
  }

  let paceAlignmentScore = 0;
  if (a.paceOfDating && b.paceOfDating) {
    if (a.paceOfDating === b.paceOfDating) {
      paceAlignmentScore = 15;
    } else if (
      a.paceOfDating.toLowerCase().includes("slow") &&
      b.paceOfDating.toLowerCase().includes("slow")
    ) {
      paceAlignmentScore = 12;
    } else if (
      a.paceOfDating.toLowerCase().includes("fast") &&
      b.paceOfDating.toLowerCase().includes("fast")
    ) {
      paceAlignmentScore = 12;
    } else {
      paceAlignmentScore = 7;
    }
  } else {
    paceAlignmentScore = 8;
  }

  const eaA = a.emotionalAvailability ?? 3;
  const eaB = b.emotionalAvailability ?? 3;
  const diff = Math.abs(eaA - eaB);
  let readinessAlignmentScore = 0;
  if (diff <= 1) {
    readinessAlignmentScore = 15;
  } else if (diff === 2) {
    readinessAlignmentScore = 10;
  } else {
    readinessAlignmentScore = 5;
  }

  let score =
    goalsAlignmentScore + valuesAlignmentScore + paceAlignmentScore + readinessAlignmentScore;

  if (hardBlockers.length > 0) {
    score = Math.min(score, 35);
  }

  let label: CompatibilityLabel = "mixed";
  if (hardBlockers.length > 0) {
    label = "blocked";
  } else if (score >= 80) {
    label = "great";
  } else if (score >= 65) {
    label = "good";
  } else if (score >= 45) {
    label = "mixed";
  } else {
    label = "poor";
  }

  const reasonsPositive: string[] = [];
  const reasonsNegative: string[] = [];
  const suggestedConversationTopics: string[] = [];
  const riskFlags: string[] = [];

  if (wantsSeriousA && wantsSeriousB) {
    reasonsPositive.push("You are both looking for a serious, long-term relationship in the next 12 months.");
  }

  if (sharedValues >= 3) {
    reasonsPositive.push("You share several core values you are looking for in a partner.");
  } else if (sharedValues === 0) {
    reasonsNegative.push("You listed very few overlapping values in what you want from a partner.");
  }

  if (diff >= 2) {
    reasonsNegative.push("Your self-rated emotional availability levels are quite different.");
    riskFlags.push("Different readiness levels could lead to misaligned expectations or pacing.");
    suggestedConversationTopics.push("Talk about where each of you is in your dating journey right now.");
  }

  if (paceAlignmentScore >= 12) {
    reasonsPositive.push("You prefer a similar pace for getting to know someone.");
  } else {
    suggestedConversationTopics.push("Discuss how quickly you like things to move when you start seeing someone new.");
  }

  const summary =
    label === "blocked"
      ? "There are one or more serious mismatches in your goals or dealbreakers that may make a relationship difficult."
      : "You share some promising areas of alignment, along with a few differences it would be wise to talk about early.";

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    label,
    summary,
    reasonsPositive,
    reasonsNegative,
    hardBlockers,
    suggestedConversationTopics,
    riskFlags
  };
}

interface LLMCompatibilityPayload {
  a: VeramiIntake;
  b: VeramiIntake;
  baseline?: CompatibilityResult;
}

export async function evaluateCompatibilityWithLLM(
  payload: LLMCompatibilityPayload
): Promise<CompatibilityResult> {
  const { a, b, baseline } = payload;

  const systemPrompt = `
You are Verami, a human-first dating concierge.
You evaluate compatibility between two people who have both completed a structured intake.

You are assessing compatibility ONLY for emotionally mature, long-term partnership, not casual flings.

You will be given:
- "userA" intake: including relationshipStatus, relationshipGoal12Months, emotionalAvailability, datingBandwidth, datingAppsExperience, relationshipWork, selfPatternReflection, growthAreas, partnerValues, dealbreakers, paceOfDating, aiComfortMatrix, postDateNudges, productNonNegotiable, definitionOfSuccess, and any narrative answers like visionOfPartnership, doneTolerating, workingOnInSelf.
- "userB" intake: same fields.
- Optionally, a "baseline" compatibility result from a simple deterministic function.

Your tasks:
1) Check for obvious hard blockers (e.g. one person wants casual only while the other wants serious, extremely conflicting dealbreakers).
2) Evaluate potential compatibility for a serious, emotionally healthy relationship along dimensions like:
   - Alignment of goals and timelines
   - Overlap and potential tension in values and dealbreakers
   - Readiness and emotional availability
   - Preferred pace and bandwidth for dating
   - Evidence of self-awareness and willingness to do the work
3) Use the baseline result as a hint, not as absolute truth. You may adjust the score and label if the nuanced information suggests otherwise.
4) Be honest but kind. Your explanations should be concise and constructive.

Output:
Return a single JSON object with this shape (no extra commentary):

{
  "score": number between 0 and 100,
  "label": "great" | "good" | "mixed" | "poor" | "blocked",
  "summary": string,
  "reasonsPositive": string[],
  "reasonsNegative": string[],
  "hardBlockers": string[],
  "suggestedConversationTopics": string[],
  "riskFlags": string[]
}
`.trim();

  const userPrompt = {
    role: "user" as const,
    content: JSON.stringify(
      {
        userA: a,
        userB: b,
        baseline
      },
      null,
      2
    )
  };

  const responseText = await callLLM([
    { role: "system", content: systemPrompt },
    userPrompt
  ]);

  let parsed: CompatibilityResult;
  try {
    parsed = JSON.parse(responseText) as CompatibilityResult;
  } catch (err) {
    return {
      score: baseline?.score ?? 50,
      label: baseline?.label ?? "mixed",
      summary:
        baseline?.summary ??
        "We were unable to generate a detailed compatibility analysis, so this result falls back to a neutral baseline.",
      reasonsPositive: baseline?.reasonsPositive ?? [],
      reasonsNegative: baseline?.reasonsNegative ?? [],
      hardBlockers: baseline?.hardBlockers ?? [],
      suggestedConversationTopics: baseline?.suggestedConversationTopics ?? [],
      riskFlags: baseline?.riskFlags ?? []
    };
  }

  return parsed;
}

async function callLLM(
  messages: { role: "system" | "user" | "assistant"; content: string }[]
): Promise<string> {
  const model =
    process.env.OPENAI_MODEL?.trim() ||
    process.env.OPENAI_COMPAT_MODEL?.trim() ||
    "gpt-5.2";

  const resp = await createJsonResponse({
    tag: "compatibility_llm",
    model,
    temperature: 0,
    schemaName: "compatibility_result",
    schema: {
      type: "object",
      additionalProperties: false,
      required: [
        "score",
        "label",
        "summary",
        "reasonsPositive",
        "reasonsNegative",
        "hardBlockers",
        "suggestedConversationTopics",
        "riskFlags",
      ],
      properties: {
        score: { type: "number" },
        label: { type: "string" },
        summary: { type: "string" },
        reasonsPositive: { type: "array", items: { type: "string" } },
        reasonsNegative: { type: "array", items: { type: "string" } },
        hardBlockers: { type: "array", items: { type: "string" } },
        suggestedConversationTopics: { type: "array", items: { type: "string" } },
        riskFlags: { type: "array", items: { type: "string" } },
      },
    },
    input: messages,
  });

  const content = getResponseOutputText(resp);
  if (!content) {
    throw new Error("LLM returned no content");
  }
  return content;
}
