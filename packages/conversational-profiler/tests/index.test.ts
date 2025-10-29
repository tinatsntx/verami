import {
  applyAnswer,
  formatDistance,
  hasConfident,
  initFromForm,
  mmrDiversify,
  pickNextQuestion,
  questionBank,
  reciprocalScore
} from "../src";
import { ActiveState, Traits } from "../src/active";
import { Candidate, Question, ScoredCandidate, ProfileState } from "../src/types";

describe("conversational profiler core primitives", () => {
  const weekendQuestion = findQuestion("weekend_style_maxdiff");
  const triadQuestion = findQuestion("triad_round_1");

  it("does not repeat seeded dealbreakers when populated from form", () => {
    const state = initFromForm({
      maxDistanceKm: 15,
      seeking: ["women"],
      relationshipIntent: "serious",
      dealbreakers: { lifestyle: { smoking: "no" } }
    });
    const scored = buildCandidates().map((candidate, index) => ({
      candidate,
      score: 1 - index * 0.05
    }));
    const activeState = toActiveState(state, scored, { targetConfidence: 0.9, K: 3 });
    const next = pickNextQuestion(activeState);
    expect(next.id).not.toBe("dealbreaker_distance");
    expect(next.id).not.toBe("dealbreaker_orientation");
    expect(next.id).not.toBe("dealbreaker_smoking");
  });

  it("applies best/worst answers to soft preferences and marks features as confident", () => {
    let state = initFromForm({});
    state = applyAnswer(state, { question: weekendQuestion, best: "Hiking/outdoors", worst: "Music/nightlife" });
    const outdoorsPref = state.softPrefs.find((pref) => pref.feature === "lifestyle.outdoorsy");
    const nightlifePref = state.softPrefs.find((pref) => pref.feature === "lifestyle.nightlife");
    expect(outdoorsPref?.weight).toBeGreaterThan(0);
    expect(outdoorsPref?.confidence).toBeGreaterThanOrEqual(0.7);
    expect(nightlifePref?.weight).toBeLessThan(0);
    expect(nightlifePref?.confidence).toBeGreaterThanOrEqual(0.7);
  });

  it("ladders calibration questions without repeating answered prompts", () => {
    let state = initFromForm({});
    state.askedQuestions = [
      "dealbreaker_orientation",
      "dealbreaker_age_range",
      "dealbreaker_distance",
      "dealbreaker_smoking",
      "dealbreaker_children",
      "intent_level",
      "relationship_pace",
      "communication_style"
    ];

    const weekend = findQuestion("weekend_style_maxdiff");
    expect(weekend.depends_on).toEqual(
      expect.arrayContaining([
        "dealbreaker_orientation",
        "dealbreaker_age_range",
        "dealbreaker_distance",
        "dealbreaker_smoking",
        "dealbreaker_children",
        "intent_level",
        "relationship_pace",
        "communication_style"
      ])
    );
    expect(weekend.when(state)).toBe(true);
    state = applyAnswer(state, {
      question: weekend,
      best: weekend.choices[0],
      worst: weekend.choices[weekend.choices.length - 1]
    });
    expect(hasConfident(state, "lifestyle.outdoorsy", 0.7)).toBe(true);
    expect(hasConfident(state, "lifestyle.nightlife", 0.7)).toBe(true);

    const social = findQuestion("social_energy");
    expect(social.depends_on).toEqual(expect.arrayContaining(["weekend_style_maxdiff"]));
    expect(social.when(state)).toBe(true);
    state = applyAnswer(state, { question: social, choice: social.choices[1] });
    expect(social.when(state)).toBe(false);

    const chronotype = findQuestion("chronotype");
    expect(chronotype.depends_on).toEqual(expect.arrayContaining(["social_energy"]));
    expect(chronotype.when(state)).toBe(true);
    state = applyAnswer(state, { question: chronotype, choice: chronotype.choices[1] });
    expect(chronotype.when(state)).toBe(false);

    const socialPref = state.softPrefs.find((pref) => pref.feature === "social.energy");
    expect(socialPref?.confidence).toBeGreaterThanOrEqual(0.7);
    const chronotypePref = state.softPrefs.find((pref) => pref.feature === "lifestyle.chronotype");
    expect(chronotypePref?.confidence).toBeGreaterThanOrEqual(0.7);
  });

  it("normalises intake into canonical slots", () => {
    const state = initFromForm({
      seekingPreferences: ["men", "non-binary"],
      max_distance_km: "25",
      wantsKids: "open",
      lifestyle: { weekend: "outdoors", smoking: "no" },
      preferences: {
        values: ["Outdoorsy", "Art & Culture"]
      }
    });
    expect(state.hardConstraints.seeking).toEqual(["men", "non-binary"]);
    expect(state.hardConstraints.maxDistanceKm).toBe(25);
    expect(state.hardConstraints.dealbreakers?.["family.wantsKids"]).toBe("open");
    const outdoorsPref = state.softPrefs.find((pref) => pref.feature === "lifestyle.outdoorsy");
    expect(outdoorsPref).toBeTruthy();
  });

  it("records latent pairwise preferences from triad feedback", () => {
    let state = initFromForm({});
    state = applyAnswer(state, { question: triadQuestion, choice: "B" });
    const implicitKeys = Object.keys(state.implicitSignals);
    expect(implicitKeys.some((key) => key.startsWith("triad_round_1"))).toBe(true);
  });

  it("diversified slates favour distinct embeddings", () => {
    const candidates = buildCandidates();
    const scored: ScoredCandidate[] = candidates.map((candidate, index) => ({
      candidate,
      score: 1 - index * 0.05
    }));
    const diversified = mmrDiversify(scored, 0.35, 4);
    const ids = diversified.map((entry) => entry.candidate.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("reciprocal scores shift when candidate interest weights change", () => {
    const state = initFromForm({
      lifestyle: { smoking: "no" }
    });
    const candidate: Candidate = {
      id: "cand-a",
      displayName: "Jordan",
      summary: "Outdoorsy extrovert",
      embedding: Array(12).fill(0.2),
      attributes: { lifestyle: { smoking: "no" } },
      lifestyle: { smoking: "no" },
      attractivenessWeights: [{ feature: "lifestyle.outdoorsy", weight: 0.9, confidence: 0.7 }]
    };
    const alternative: Candidate = {
      ...candidate,
      id: "cand-b",
      attractivenessWeights: [{ feature: "lifestyle.outdoorsy", weight: -0.7, confidence: 0.7 }]
    };
    const positive = reciprocalScore(state, candidate);
    const negative = reciprocalScore(state, alternative);
    expect(positive).toBeGreaterThan(negative);
  });

  it("formats distance with miles-first copy", () => {
    expect(formatDistance(39)).toBe("24 mi (39 km)");
    expect(formatDistance(null)).toBe("0 mi (0 km)");
  });
});

function findQuestion(id: string): Question {
  const question = questionBank.find((item) => item.id === id);
  if (!question) {
    throw new Error(`Question ${id} not found in bank`);
  }
  return question;
}

function buildCandidates(): Candidate[] {
  const baseEmbedding = (offset: number) => Array.from({ length: 12 }, (_, idx) => (idx === 0 ? 1 - offset : offset));
  return [
    createCandidate("cand-1", baseEmbedding(0), "primary"),
    createCandidate("cand-2", baseEmbedding(0.1), "primary"),
    createCandidate("cand-3", baseEmbedding(0.5), "secondary"),
    createCandidate("cand-4", baseEmbedding(0.9), "secondary")
  ];
}

function createCandidate(id: string, embedding: number[], group: string): Candidate {
  return {
    id,
    displayName: id,
    summary: "Test candidate",
    attributes: {
      lifestyle: { smoking: "no" },
      group
    },
    embedding,
    lifestyle: { smoking: "no" }
  };
}

function toActiveState(
  profile: ProfileState,
  scored: ScoredCandidate[],
  overrides: Partial<ActiveState> = {}
): ActiveState {
  const candidatePool = scored.map(({ candidate }) => ({
    id: candidate.id,
    profileText: candidate.summary ?? candidate.displayName ?? "",
    metadata: {
      distanceMiles:
        typeof candidate.distanceKm === "number"
          ? Math.round(candidate.distanceKm * 0.621371)
          : undefined,
      smoking: candidate.lifestyle?.smoking
    }
  }));

  const traits: Traits = {
    distance_flex: { value: 20, confidence: 0.4 },
    smoking: { value: "no", confidence: 0.4 },
    relationship_intent: { value: "serious", confidence: 0.4 }
  };

  const state: ActiveState = {
    askedQuestions: [...(profile.askedQuestions ?? [])],
    candidatePool,
    userTraits: traits,
    targetConfidence: 0.78,
    K: 3,
    ...overrides
  };

  if (overrides.userTraits) {
    state.userTraits = overrides.userTraits;
  }

  return state;
}
