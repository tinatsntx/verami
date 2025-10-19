import { Question } from "./types";

export const questionBank: Question[] = [
  {
    id: "dealbreaker_children",
    kind: "single",
    text: "Are you open to having (more) kids in the future?",
    choices: ["Yes", "No", "Open to either"],
    reveals: [
      {
        feature: "dealbreakers.family.wantsKids",
        weight: 0,
        valueMap: { Yes: "yes", No: "no", "Open to either": "open" },
        kind: "hard",
        confidenceBoost: 0.75
      }
    ],
    depends_on: [],
    when: (state) =>
      !(
        state.hardConstraints.dealbreakers &&
        (state.hardConstraints.dealbreakers as Record<string, unknown>)["family.wantsKids"]
      ),
    dealbreaker: true,
    estimatedSeconds: 6
  },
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
    choices: ["<=5 km", "<=15 km", "<=25 km", "<=50 km", "Any distance"],
    reveals: [
      {
        feature: "geo.max_distance_km",
        weight: 0,
        valueMap: { "<=5 km": 5, "<=15 km": 15, "<=25 km": 25, "<=50 km": 50, "Any distance": 9999 },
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
    text: "Pick the MOST and LEAST 'you' for weekends:",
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
    id: "single_featured_outing",
    kind: "single",
    text: "Which first-date vibe sounds most like you?",
    choices: ["Live music night", "Art gallery pop-in", "Scenic hike", "Coffee tasting"],
    reveals: [
      {
        feature: "values.tag_live_music",
        weight: 0.9,
        valueMap: {
          "Live music night": "values.tag_live_music",
          "Art gallery pop-in": "values.tag_art",
          "Scenic hike": "values.tag_hiking",
          "Coffee tasting": "values.tag_coffee"
        }
      }
    ],
    depends_on: [],
    when: (state) =>
      !state.softPrefs.some((pref) =>
        ["values.tag_live_music", "values.tag_art", "values.tag_hiking", "values.tag_coffee"].includes(pref.feature)
      ),
    estimatedSeconds: 8
  },
  {
    id: "maxdiff_social_energy",
    kind: "bestworst",
    text: "Pick the MOST and LEAST \"you\" social energy:",
    choices: ["Hands-on workshop", "Bookstore browsing", "Hosting friends at home", "Spontaneous night out"],
    reveals: [
      { feature: "values.tag_travel", weight: 0.6, valueMap: { "Hands-on workshop": "values.tag_travel" } },
      { feature: "values.tag_books", weight: 0.7, valueMap: { "Bookstore browsing": "values.tag_books" } },
      { feature: "lifestyle.hosting", weight: 0.6, valueMap: { "Hosting friends at home": "hosting" } },
      { feature: "lifestyle.nightlife", weight: 0.8, valueMap: { "Spontaneous night out": "night_out" } }
    ],
    depends_on: [],
    when: (state) => !state.softPrefs.some((pref) => pref.feature === "lifestyle.nightlife"),
    estimatedSeconds: 12
  },
  {
    id: "single_check_in_style",
    kind: "single",
    text: "How do you like the concierge to check in?",
    choices: ["Daily quick pulses", "A thoughtful weekly digest", "Only when there's news"],
    reveals: [
      {
        feature: "pref.concierge_checkins",
        weight: 0.5,
        valueMap: {
          "Daily quick pulses": "daily",
          "A thoughtful weekly digest": "weekly",
          "Only when there's news": "async"
        }
      }
    ],
    depends_on: [],
    when: (state) => !state.softPrefs.some((pref) => pref.feature === "pref.concierge_checkins"),
    estimatedSeconds: 6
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
  },
  {
    id: "single_concierge_expectation",
    kind: "single",
    text: "What do you want the concierge to focus on next?",
    choices: ["Surface intros", "Polish my profile", "Date ideas", "Something else"],
    reveals: [
      {
        feature: "pref.concierge_focus",
        weight: 0.5,
        valueMap: {
          "Surface intros": "intros",
          "Polish my profile": "profile",
          "Date ideas": "dates",
          "Something else": "other"
        }
      }
    ],
    depends_on: [],
    when: (state) => !state.softPrefs.some((pref) => pref.feature === "pref.concierge_focus"),
    estimatedSeconds: 6
  }
];
