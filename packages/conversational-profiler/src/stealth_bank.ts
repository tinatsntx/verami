/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Traits } from "./active";

export type ScenarioOption = {
  id: string;
  prior: number;
  deltas: Array<{ trait: string; setValue: any; deltaConfidence: number }>;
};

export type Scenario = {
  id: string;
  when: (traits: Traits) => boolean;
  options: ScenarioOption[];
  weight?: number;
};

export const SCENARIOS: Scenario[] = [
  // Lifestyle & logistics
  {
    id: "weekend_tempo",
    weight: 1,
    when: (t) => (t?.tempo?.confidence ?? 0) < 0.6,
    options: [
      { id: "outdoors", prior: 0.4, deltas: [{ trait: "tempo", setValue: "active", deltaConfidence: 0.3 }] },
      { id: "friends", prior: 0.3, deltas: [{ trait: "tempo", setValue: "social", deltaConfidence: 0.3 }] },
      { id: "home", prior: 0.3, deltas: [{ trait: "tempo", setValue: "cozy", deltaConfidence: 0.3 }] }
    ]
  },
  {
    id: "first_meet_style",
    weight: 1,
    when: (t) => (t?.date_style?.confidence ?? 0) < 0.6,
    options: [
      { id: "walk_coffee", prior: 0.4, deltas: [{ trait: "date_style", setValue: "lowkey", deltaConfidence: 0.3 }] },
      { id: "activity", prior: 0.35, deltas: [{ trait: "date_style", setValue: "activity", deltaConfidence: 0.3 }] },
      { id: "dinner", prior: 0.25, deltas: [{ trait: "date_style", setValue: "dinner", deltaConfidence: 0.3 }] }
    ]
  },
  // Connection & pacing
  {
    id: "comm_cadence",
    weight: 0.9,
    when: (t) => (t?.communication_cadence?.confidence ?? 0) < 0.6,
    options: [
      {
        id: "daily",
        prior: 0.4,
        deltas: [{ trait: "communication_cadence", setValue: "daily", deltaConfidence: 0.3 }]
      },
      {
        id: "few_week",
        prior: 0.4,
        deltas: [{ trait: "communication_cadence", setValue: "few_week", deltaConfidence: 0.3 }]
      },
      {
        id: "weekend",
        prior: 0.2,
        deltas: [{ trait: "communication_cadence", setValue: "weekend", deltaConfidence: 0.3 }]
      }
    ]
  },
  {
    id: "conflict_style",
    weight: 1,
    when: (t) => (t?.conflict_style?.confidence ?? 0) < 0.6,
    options: [
      { id: "talk_it_out", prior: 0.45, deltas: [{ trait: "conflict_style", setValue: "talk_it_out", deltaConfidence: 0.3 }] },
      { id: "cool_off", prior: 0.35, deltas: [{ trait: "conflict_style", setValue: "cool_off", deltaConfidence: 0.3 }] },
      { id: "avoidant", prior: 0.2, deltas: [{ trait: "conflict_style", setValue: "avoidant", deltaConfidence: 0.3 }] }
    ]
  },
  // Planning vs spontaneity / stability vs excitement
  {
    id: "planning_preference",
    weight: 0.8,
    when: (t) => (t?.planning_preference?.confidence ?? 0) < 0.6,
    options: [
      {
        id: "spontaneous",
        prior: 0.4,
        deltas: [{ trait: "planning_preference", setValue: 0.2, deltaConfidence: 0.3 }]
      },
      {
        id: "balanced",
        prior: 0.4,
        deltas: [{ trait: "planning_preference", setValue: 0.5, deltaConfidence: 0.3 }]
      },
      {
        id: "planned",
        prior: 0.2,
        deltas: [{ trait: "planning_preference", setValue: 0.8, deltaConfidence: 0.3 }]
      }
    ]
  },
  {
    id: "stability_vs_excitement",
    weight: 0.8,
    when: (t) => (t?.stability_vs_excitement?.confidence ?? 0) < 0.6,
    options: [
      {
        id: "stable",
        prior: 0.5,
        deltas: [{ trait: "stability_vs_excitement", setValue: 0.25, deltaConfidence: 0.3 }]
      },
      {
        id: "balanced",
        prior: 0.3,
        deltas: [{ trait: "stability_vs_excitement", setValue: 0.5, deltaConfidence: 0.3 }]
      },
      {
        id: "exciting",
        prior: 0.2,
        deltas: [{ trait: "stability_vs_excitement", setValue: 0.75, deltaConfidence: 0.3 }]
      }
    ]
  },
  // Daily rhythm & social energy
  {
    id: "chronotype",
    weight: 0.9,
    when: (t) => (t?.chronotype?.confidence ?? 0) < 0.6,
    options: [
      { id: "early", prior: 0.4, deltas: [{ trait: "chronotype", setValue: "early", deltaConfidence: 0.3 }] },
      { id: "mixed", prior: 0.3, deltas: [{ trait: "chronotype", setValue: "mixed", deltaConfidence: 0.3 }] },
      { id: "late", prior: 0.3, deltas: [{ trait: "chronotype", setValue: "late", deltaConfidence: 0.3 }] }
    ]
  },
  {
    id: "social_energy",
    weight: 0.9,
    when: (t) => (t?.social_energy?.confidence ?? 0) < 0.6,
    options: [
      { id: "intro_lean", prior: 0.35, deltas: [{ trait: "social_energy", setValue: "intro_lean", deltaConfidence: 0.3 }] },
      { id: "ambivert", prior: 0.45, deltas: [{ trait: "social_energy", setValue: "ambivert", deltaConfidence: 0.3 }] },
      { id: "extro_lean", prior: 0.2, deltas: [{ trait: "social_energy", setValue: "extro_lean", deltaConfidence: 0.3 }] }
    ]
  },
  // Pets/Home life & budget comfort
  {
    id: "pet_friendly",
    weight: 0.7,
    when: (t) => (t?.pet_friendly?.confidence ?? 0) < 0.6,
    options: [
      { id: "love_pets", prior: 0.5, deltas: [{ trait: "pet_friendly", setValue: "love", deltaConfidence: 0.3 }] },
      { id: "okay_pets", prior: 0.3, deltas: [{ trait: "pet_friendly", setValue: "ok", deltaConfidence: 0.3 }] },
      { id: "no_pets", prior: 0.2, deltas: [{ trait: "pet_friendly", setValue: "no", deltaConfidence: 0.3 }] }
    ]
  },
  {
    id: "budget_comfort",
    weight: 0.7,
    when: (t) => (t?.budget_comfort?.confidence ?? 0) < 0.6,
    options: [
      { id: "lowkey", prior: 0.5, deltas: [{ trait: "budget_comfort", setValue: "lowkey", deltaConfidence: 0.3 }] },
      { id: "balanced", prior: 0.35, deltas: [{ trait: "budget_comfort", setValue: "balanced", deltaConfidence: 0.3 }] },
      { id: "splurge", prior: 0.15, deltas: [{ trait: "budget_comfort", setValue: "splurge", deltaConfidence: 0.3 }] }
    ]
  }
];
