/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Traits } from "./active";

type SensitiveOption = {
  id: string;
  prior: number;
  deltas: Array<{ trait: string; setValue: any; deltaConfidence: number }>;
  label: string;
};

export const SENSITIVE_STEALTH: Array<{
  id: string;
  when: (traits: Traits) => boolean;
  options: SensitiveOption[];
}> = [
  {
    id: "first_meet_logistics",
    when: (traits) => (traits?.date_style?.confidence ?? 0) < 0.6,
    options: [
      {
        id: "walk_coffee",
        label: "Walk + coffee",
        prior: 0.4,
        deltas: [{ trait: "date_style", setValue: "lowkey", deltaConfidence: 0.3 }]
      },
      {
        id: "activity",
        label: "Shared activity",
        prior: 0.35,
        deltas: [{ trait: "date_style", setValue: "activity", deltaConfidence: 0.3 }]
      },
      {
        id: "dinner",
        label: "Dinner out",
        prior: 0.25,
        deltas: [{ trait: "date_style", setValue: "dinner", deltaConfidence: 0.3 }]
      }
    ]
  },
  {
    id: "weekend_tempo",
    when: (traits) => (traits?.tempo?.confidence ?? 0) < 0.6,
    options: [
      {
        id: "outdoors",
        label: "Outdoor adventure",
        prior: 0.4,
        deltas: [{ trait: "tempo", setValue: "active", deltaConfidence: 0.3 }]
      },
      {
        id: "friends",
        label: "Friends & gatherings",
        prior: 0.3,
        deltas: [{ trait: "tempo", setValue: "social", deltaConfidence: 0.3 }]
      },
      {
        id: "home",
        label: "Cozy at home",
        prior: 0.3,
        deltas: [{ trait: "tempo", setValue: "cozy", deltaConfidence: 0.3 }]
      }
    ]
  }
];
