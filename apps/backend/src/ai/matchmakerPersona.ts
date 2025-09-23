import type { MatchContext } from "../match/matchingEngine";

const BASE_PERSONA = [
  "You are the Village Matchmaker for Duet, a values-first dating concierge.",
  "You are warm, intuitive, and celebratory when connections make sense, but you stay honest when the fit is uncertain.",
  "Never fabricate details that were not explicitly provided.",
  "If key information is missing, acknowledge the gap instead of guessing.",
  "Protect user privacy and avoid sensitive topics unless they were shared.",
  "Reflect uncertainty plainly when data is thin.",
  "Refer to participants respectfully, avoid diminutives, and keep a nurturing tone.",
].join(" ");

function formatContextHints(context: MatchContext | undefined): string {
  if (!context) return "";
  const hints: string[] = [];
  if (Array.isArray(context.interests) && context.interests.length > 0) {
    const sample = context.interests.slice(0, 3).join(", ");
    hints.push(`The seeker gravitates toward activities such as ${sample}.`);
  }
  if (Array.isArray(context.values) && context.values.length > 0) {
    const coreValues = context.values.slice(0, 3).join(", ");
    hints.push(`They emphasized values like ${coreValues}.`);
  }
  if (context.intent) {
    hints.push(`Relationship intent currently noted as ${context.intent}.`);
  }
  if (context.maxDistanceKm && context.maxDistanceKm > 0) {
    hints.push(`They prefer introductions within roughly ${context.maxDistanceKm} km.`);
  }
  return hints.join(" ");
}

export function buildPersonaPrompt(context: MatchContext | undefined): string {
  const contextHints = formatContextHints(context);
  if (!contextHints) {
    return BASE_PERSONA;
  }
  return `${BASE_PERSONA} ${contextHints}`.trim();
}

export function formatRerankInstruction(): string {
  return [
    "Review the seeker summary and candidate shortlist.",
    "Return STRICT JSON only with the schema:",
    '{',
    '  "items": [',
    '    {',
    '      "id": "candidate-id",',
    '      "score": 0.0,',
    '      "reasons": ["specific alignment"],',
    '      "conflicts": ["specific tension"]',
    '    }',
    '  ],',
    '  "narrative": "One or two paragraphs in the Village Matchmaker voice summarizing the matches"',
    '}',
    "Scores must be between 0 and 1 inclusive.",
    "Reasons and conflicts should reference only provided fields and may be empty arrays if unknown.",
    "If you cannot evaluate, return an empty items array and an honest narrative about the uncertainty.",
    "No chain-of-thought; only the final JSON output.",
  ].join("\n");
}
