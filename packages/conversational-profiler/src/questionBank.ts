import { hasConfident, hasHighSignalPreference, needsAnyOf } from "./profileState";
import type { ProfileState } from "./types";
import { Question } from "./types";

const SINGLE_SECONDS = 10;
const BEST_WORST_SECONDS = 18;

export const questionBank: Question[] = [
  {
    id: "dealbreaker_orientation",
    kind: "single",
    text: "Who are you most interested in meeting?",
    choices: ["Women", "Men", "Non-binary", "Multiple genders"],
    reveals: [
      {
        feature: "hard.seeking",
        weight: 0,
        valueMap: {
          Women: ["women"],
          Men: ["men"],
          "Non-binary": ["non-binary"],
          "Multiple genders": ["women", "men", "non-binary"]
        },
        kind: "hard",
        confidenceBoost: 0.9
      }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level"
    ],
    when: (state) => !hasConfident(state, "hard.seeking"),
    dealbreaker: true,
    estimatedSeconds: SINGLE_SECONDS
  },
  {
    id: "dealbreaker_age_range",
    kind: "single",
    text: "What age range feels like home for intros?",
    choices: [
      "Mostly early 20s (20-27)",
      "Late 20s through early 30s (27-34)",
      "30s focus (30-39)",
      "40s focus (38-49)",
      "Open to 25-50"
    ],
    reveals: [
      {
        feature: "hard.age_range_min",
        weight: 0,
        valueMap: {
          "Mostly early 20s (20-27)": 20,
          "Late 20s through early 30s (27-34)": 27,
          "30s focus (30-39)": 30,
          "40s focus (38-49)": 38,
          "Open to 25-50": 25
        },
        kind: "hard",
        confidenceBoost: 0.75
      },
      {
        feature: "hard.age_range_max",
        weight: 0,
        valueMap: {
          "Mostly early 20s (20-27)": 27,
          "Late 20s through early 30s (27-34)": 34,
          "30s focus (30-39)": 39,
          "40s focus (38-49)": 49,
          "Open to 25-50": 50
        },
        kind: "hard",
        confidenceBoost: 0.75
      }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace",
      "communication_style"
    ],
    when: (state) => !hasConfident(state, "hard.ageRange"),
    dealbreaker: true,
    estimatedSeconds: SINGLE_SECONDS
  },
  {
    id: "dealbreaker_distance",
    kind: "single",
    text: "What's the furthest you're open to meeting someone from?",
    choices: [
      "Within 3 miles (5 km)",
      "Within 10 miles (16 km)",
      "Within 20 miles (32 km)",
      "Within 35 miles (56 km)",
      "I'm flexible on distance"
    ],
    reveals: [
      {
        feature: "geo.max_distance_km",
        weight: 0,
        valueMap: {
          "Within 3 miles (5 km)": 5,
          "Within 10 miles (16 km)": 16,
          "Within 20 miles (32 km)": 32,
          "Within 35 miles (56 km)": 56,
          "I'm flexible on distance": 120
        },
        kind: "hard",
        confidenceBoost: 0.8
      }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace",
      "communication_style"
    ],
    when: (state) => !hasConfident(state, "geo.max_distance_km"),
    dealbreaker: true,
    estimatedSeconds: SINGLE_SECONDS
  },
  {
    id: "dealbreaker_smoking",
    kind: "single",
    text: "Any hard lines around smoking?",
    choices: ["Matches must be non-smokers", "Social/occasional is fine", "No preference"],
    reveals: [
      {
        feature: "dealbreakers.lifestyle.smoking",
        weight: 0,
        valueMap: {
          "Matches must be non-smokers": "no",
          "Social/occasional is fine": "social",
          "No preference": "any"
        },
        kind: "hard",
        confidenceBoost: 0.7
      }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace",
      "communication_style",
      "travel_frequency"
    ],
    when: (state) => !hasConfident(state, "dealbreakers.lifestyle.smoking"),
    dealbreaker: true,
    estimatedSeconds: SINGLE_SECONDS
  },
  {
    id: "dealbreaker_children",
    kind: "single",
    text: "How do you feel about future kids?",
    choices: ["Definitely want kids", "Open or unsure", "Don't plan on kids"],
    reveals: [
      {
        feature: "dealbreakers.family.wantsKids",
        weight: 0,
        valueMap: {
          "Definitely want kids": "yes",
          "Open or unsure": "open",
          "Don't plan on kids": "no"
        },
        kind: "hard",
        confidenceBoost: 0.75
      }
    ],
    depends_on: [],
    when: (state) => !hasConfident(state, "dealbreakers.family.wantsKids"),
    dealbreaker: true,
    estimatedSeconds: SINGLE_SECONDS
  },
  {
    id: "intent_level",
    kind: "single",
    text: "What's your relationship goal right now?",
    choices: [
      "Actively seeking a committed partner",
      "Open to seeing where it goes",
      "Keeping it casual for now"
    ],
    reveals: [
      {
        feature: "intent.level",
        weight: 0.7,
        valueMap: {
          "Actively seeking a committed partner": "serious",
          "Open to seeing where it goes": "open",
          "Keeping it casual for now": "casual"
        },
        confidenceBoost: 0.7
      }
    ],
    depends_on: [],
    when: (state) => needsAnyOf(state, ["intent.level"]),
    estimatedSeconds: SINGLE_SECONDS
  },
  {
    id: "relationship_pace",
    kind: "single",
    text: "How quickly do you like to build momentum?",
    choices: ["Happy to dive in fast", "Prefer a steady build", "Start slow and deliberate"],
    reveals: [
      {
        feature: "relationship.pace",
        weight: 0.6,
        valueMap: {
          "Happy to dive in fast": "fast",
          "Prefer a steady build": "steady",
          "Start slow and deliberate": "slow"
        },
        confidenceBoost: 0.75
      }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level"
    ],
    when: (state) => needsAnyOf(state, ["relationship.pace"], 0.5),
    estimatedSeconds: SINGLE_SECONDS
  },
  {
    id: "communication_style",
    kind: "bestworst",
    text: "Pick the MOST and LEAST 'you' for staying connected:",
    choices: ["Daily texts", "Quick calls", "Voice notes", "See each other weekly"],
    reveals: [
      { feature: "communication.daily_texts", weight: 0.65, confidenceBoost: 0.8 },
      { feature: "communication.calls", weight: 0.6, confidenceBoost: 0.75 },
      { feature: "communication.voice_notes", weight: 0.6, confidenceBoost: 0.75 },
      { feature: "communication.weekly_checkins", weight: 0.55, confidenceBoost: 0.75 }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace"
    ],
    when: (state) =>
      needsAnyOf(state, [
        "communication.daily_texts",
        "communication.calls",
        "communication.voice_notes",
        "communication.weekly_checkins"
      ], 0.65),
    estimatedSeconds: BEST_WORST_SECONDS,
    optional: false
  },
  {
    id: "weekend_style_maxdiff",
    kind: "bestworst",
    text: "Pick the MOST and LEAST weekend vibe for you:",
    choices: ["Hiking/outdoors", "Art/museums", "Cooking at home", "Music/nightlife"],
    reveals: [
      { feature: "lifestyle.outdoorsy", weight: 0.7, confidenceBoost: 0.75 },
      { feature: "lifestyle.culture", weight: 0.65, confidenceBoost: 0.75 },
      { feature: "lifestyle.homebody", weight: 0.65, confidenceBoost: 0.75 },
      { feature: "lifestyle.nightlife", weight: 0.7, confidenceBoost: 0.75 }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace",
      "communication_style"
    ],
    when: (state) =>
      needsAnyOf(state, ["lifestyle.outdoorsy", "lifestyle.culture", "lifestyle.homebody", "lifestyle.nightlife"], 0.65),
    estimatedSeconds: BEST_WORST_SECONDS,
    optional: false
  },
  {
    id: "social_energy",
    kind: "single",
    text: "Where do you sit on the social energy spectrum?",
    choices: ["Introverted", "Ambivert", "Extroverted"],
    reveals: [
      {
        feature: "social.energy",
        weight: 0.6,
        valueMap: { Introverted: "introvert", Ambivert: "ambivert", Extroverted: "extrovert" },
        confidenceBoost: 0.8
      }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace",
      "communication_style",
      "weekend_style_maxdiff"
    ],
    when: (state) => needsAnyOf(state, ["social.energy"], 0.7),
    estimatedSeconds: SINGLE_SECONDS,
    optional: false
  },
  {
    id: "chronotype",
    kind: "single",
    text: "What's your natural rhythm?",
    choices: ["Early bird", "Flexible depending on the week", "Night owl"],
    reveals: [
      {
        feature: "lifestyle.chronotype",
        weight: 0.55,
        valueMap: {
          "Early bird": "morning",
          "Flexible depending on the week": "flexible",
          "Night owl": "evening"
        },
        confidenceBoost: 0.75
      }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace",
      "communication_style",
      "weekend_style_maxdiff",
      "social_energy"
    ],
    when: (state) => needsAnyOf(state, ["lifestyle.chronotype"], 0.7),
    estimatedSeconds: SINGLE_SECONDS,
    optional: false
  },
  {
    id: "pets_policy",
    kind: "single",
    text: "How do pets fit into your life?",
    choices: ["Must love living with pets", "Open either way", "Prefer no pets at home"],
    reveals: [
      {
        feature: "pets.policy",
        weight: 0.6,
        valueMap: {
          "Must love living with pets": "must_love",
          "Open either way": "open",
          "Prefer no pets at home": "no_pets"
        },
        confidenceBoost: 0.75
      }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace",
      "communication_style",
      "weekend_style_maxdiff",
      "social_energy",
      "chronotype"
    ],
    when: (state) => needsAnyOf(state, ["pets.policy"], 0.7),
    estimatedSeconds: SINGLE_SECONDS,
    optional: false
  },
  {
    id: "travel_frequency",
    kind: "single",
    text: "How often do you like to travel?",
    choices: ["Monthly-ish getaways", "Quarterly trips", "Once a year", "Prefer staying local"],
    reveals: [
      {
        feature: "lifestyle.travel_frequency",
        weight: 0.55,
        valueMap: {
          "Monthly-ish getaways": "monthly",
          "Quarterly trips": "quarterly",
          "Once a year": "yearly",
          "Prefer staying local": "local"
        },
        confidenceBoost: 0.75
      }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace",
      "communication_style",
      "weekend_style_maxdiff",
      "social_energy",
      "chronotype",
      "pets_policy"
    ],
    when: (state) => needsAnyOf(state, ["lifestyle.travel_frequency"], 0.7),
    estimatedSeconds: SINGLE_SECONDS,
    optional: false
  },
  {
    id: "fitness_rhythm",
    kind: "single",
    text: "What's your fitness rhythm right now?",
    choices: ["Daily routine", "A few times a week", "When inspiration hits", "Not a focus currently"],
    reveals: [
      {
        feature: "lifestyle.fitness_rhythm",
        weight: 0.55,
        valueMap: {
          "Daily routine": "daily",
          "A few times a week": "weekly",
          "When inspiration hits": "ad hoc",
          "Not a focus currently": "not_focus"
        },
        confidenceBoost: 0.7
      }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace",
      "communication_style",
      "weekend_style_maxdiff",
      "social_energy",
      "chronotype",
      "pets_policy",
      "travel_frequency"
    ],
    when: (state) => needsAnyOf(state, ["lifestyle.fitness_rhythm"], 0.7),
    estimatedSeconds: SINGLE_SECONDS,
    optional: false
  },
  {
    id: "values_optional",
    kind: "bestworst",
    text: "Spot the MOST and LEAST true values for you:",
    choices: ["Depth & vulnerability", "Humour & play", "Growth mindset", "Community oriented"],
    reveals: [
      { feature: "values.depth", weight: 0.6, confidenceBoost: 0.7 },
      { feature: "values.playful", weight: 0.55, confidenceBoost: 0.7 },
      { feature: "values.growth", weight: 0.65, confidenceBoost: 0.7 },
      { feature: "values.community", weight: 0.6, confidenceBoost: 0.7 }
    ],
    depends_on: [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace",
      "communication_style",
      "weekend_style_maxdiff",
      "social_energy",
      "chronotype",
      "pets_policy",
      "travel_frequency",
      "fitness_rhythm"
    ],
    when: (state) =>
      needsAnyOf(state, ["values.depth", "values.playful", "values.growth", "values.community"], 0.65),
    estimatedSeconds: BEST_WORST_SECONDS,
    optional: false
  },
  {
    id: "triad_round_1",
    kind: "triad",
    text: "Which of these has the closest vibe right now?",
    choices: ["A", "B", "C"],
    reveals: [{ feature: "latent_pairwise_preference", weight: 3 }],
    depends_on: [],
    when: (state) => canAskTriad(state, "triad_round_1"),
    estimatedSeconds: 12
  },
  {
    id: "triad_round_2",
    kind: "triad",
    text: "Which of these has the closest vibe right now?",
    choices: ["A", "B", "C"],
    reveals: [{ feature: "latent_pairwise_preference", weight: 3 }],
    depends_on: ["triad_round_1"],
    when: (state) => canAskTriad(state, "triad_round_2"),
    estimatedSeconds: 12
  }
];

function canAskTriad(state: ProfileState, questionId: string): boolean {
  if (!hasHighSignalPreference(state)) {
    return false;
  }
  const eligibility = state.runtime?.triadEligibility?.[questionId];
  return Boolean(eligibility);
}
