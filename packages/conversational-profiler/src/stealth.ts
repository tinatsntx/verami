/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Traits } from "./active";

export interface StealthOption {
  id: string;
  label: string;
  prior: number;
  deltas: Array<{ trait: string; setValue?: any; deltaConfidence?: number }>;
}

export interface StealthQuestion {
  id: string;
  targets: string[];
  options: StealthOption[];
}

export const STEALTH_BANK: StealthQuestion[] = [
  {
    id: "first_meet_style",
    targets: ["date_style"],
    options: [
      { id: "walk_coffee", label: "Walk + coffee", prior: 0.4, deltas: [{ trait: "date_style", setValue: "lowkey", deltaConfidence: 0.25 }] },
      { id: "activity", label: "Shared activity", prior: 0.35, deltas: [{ trait: "date_style", setValue: "activity", deltaConfidence: 0.25 }] },
      { id: "dinner", label: "Dinner out", prior: 0.25, deltas: [{ trait: "date_style", setValue: "dinner", deltaConfidence: 0.25 }] }
    ]
  },
  {
    id: "weekend_tempo",
    targets: ["tempo"],
    options: [
      { id: "outdoors", label: "Outdoor adventure", prior: 0.4, deltas: [{ trait: "tempo", setValue: "active", deltaConfidence: 0.25 }] },
      { id: "friends", label: "Friends & gatherings", prior: 0.3, deltas: [{ trait: "tempo", setValue: "social", deltaConfidence: 0.25 }] },
      { id: "home", label: "Cozy at home", prior: 0.3, deltas: [{ trait: "tempo", setValue: "cozy", deltaConfidence: 0.25 }] }
    ]
  }
];

export function eligibleStealthQuestions(traits: Traits) {
  return STEALTH_BANK.filter((question) =>
    question.targets.some((target) => ((traits as any)?.[target]?.confidence ?? 0) < 0.6)
  ).map((question) => ({
    id: question.id,
    options: question.options.map((option) => ({
      id: option.id,
      label: option.label,
      prior: option.prior,
      deltas: option.deltas
    }))
  }));
}
