import { Question } from "./types";

export const questionBank: Question[] = [
  {
    id: "dealbreaker_orientation",
    kind: "single",
    text: "Who are you most interested in meeting?",
    choices: ["Women", "Men", "Non-binary", "Multiple genders"],
    reveals: [
      { feature: "hard.seeking", weight: 0, confidenceBoost: 0.9, valueMap: { Women: ["women"], Men: ["men"], "Non-binary": ["non-binary"], "Multiple genders": ["women", "men", "non-binary"] }, kind: "hard" }
    ],
    depends_on: [],
    when: (state) => !state.hardConstraints.seeking || state.hardConstraints.seeking.length === 0,
    dealbreaker: true,
    estimatedSeconds: 8
  },
  {
    id: "dealbreaker_distance",
    kind: "single",
    text: "How far is comfortable for you to date?",
    choices: ["≤5 km", "≤15 km", "≤25 km", "≤50 km", "Any distance"],
    reveals: [
      {
        feature: "geo.max_distance_km",
        weight: 0,
        valueMap: { "≤5 km": 5, "≤15 km": 15, "≤25 km": 25, "≤50 km": 50, "Any distance": 9999 },
        kind: "hard",
        confidenceBoost: 0.8
      }
    ],
    depends_on: [],
    when: (state) => state.hardConstraints.maxDistanceKm == null,
    dealbreaker: true,
    estimatedSeconds: 6
  },
  {
    id: "dealbreaker_smoking",
    kind: "single",
    text: "Do you need your matches to be non-smokers?",
    choices: ["Yes", "No preference"],
    reveals: [
      {
        feature: "dealbreakers.lifestyle.smoking",
        weight: 0,
        valueMap: { Yes: "no", "No preference": "any" },
        kind: "hard",
        confidenceBoost: 0.7
      }
    ],
    depends_on: [],
    when: (state) => !(state.hardConstraints.dealbreakers && state.hardConstraints.dealbreakers["lifestyle.smoking"]),
    dealbreaker: true,
    estimatedSeconds: 5
  },
  {
    id: "maxdiff_weekend_style",
    kind: "bestworst",
    text: "Pick the MOST and LEAST ‘you’ for weekends:",
    choices: ["Hiking/outdoors", "Art/museums", "Clubbing", "Cozy at home"],
    reveals: [
      { feature: "lifestyle.outdoorsy", weight: 0.8 },
      { feature: "lifestyle.culture", weight: 0.7 },
      { feature: "lifestyle.nightlife", weight: 0.9 },
      { feature: "lifestyle.homebody", weight: 0.8 }
    ],
    depends_on: [],
    when: () => true,
    estimatedSeconds: 12
  },
  {
    id: "maxdiff_pets",
    kind: "bestworst",
    text: "Which pet situation fits you best vs least?",
    choices: ["Must love dogs", "Cats welcome", "Open to any pets", "Prefer no pets"],
    reveals: [
      { feature: "values.dogs", weight: 0.7 },
      { feature: "values.cats", weight: 0.7 },
      { feature: "values.pet_flexible", weight: 0.6 },
      { feature: "values.pet_free", weight: 0.6 }
    ],
    depends_on: [],
    when: (state) => !state.softPrefs.some((pref) => pref.feature.startsWith("values.")),
    estimatedSeconds: 12
  },
  {
    id: "triad_candidates_round1",
    kind: "triad",
    text: "Which of these 3 feels closest to your vibe right now?",
    choices: ["A", "B", "C"],
    reveals: [{ feature: "latent_pairwise_preference", weight: 1 }],
    depends_on: [],
    when: () => true,
    estimatedSeconds: 10
  }
];
