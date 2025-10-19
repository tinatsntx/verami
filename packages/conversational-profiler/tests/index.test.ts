import {
  applyAnswer,
  expectedInformationGain,
  initFromForm,
  mmrDiversify,
  questionBank,
  reciprocalScore,
  selectNextQuestion
} from "../src";
import { Candidate, Question, ScoredCandidate } from "../src/types";

describe("conversational profiler core primitives", () => {
  const weekendQuestion = findQuestion("weekend_style_maxdiff");
  const triadQuestion = findQuestion("triad_candidates_round1");

  it("does not repeat seeded dealbreakers when populated from form", () => {
    const state = initFromForm({
      maxDistanceKm: 15,
      seeking: ["women"],
      relationshipIntent: "serious",
      dealbreakers: { lifestyle: { smoking: "no" } }
    });
    const next = selectNextQuestion(state, [0.8, 0.6, 0.4]);
    expect(next?.id).not.toBe("dealbreaker_distance");
    expect(next?.id).not.toBe("dealbreaker_orientation");
    expect(next?.id).not.toBe("dealbreaker_smoking");
  });

  it("applies best/worst answers to soft preferences and reduces information gain", () => {
    let state = initFromForm({});
    const baseline = expectedInformationGain(state, weekendQuestion, [0.7, 0.5, 0.3]);
    state = applyAnswer(state, { question: weekendQuestion, best: "Hiking/outdoors", worst: "Music/nightlife" });
    const followUp = expectedInformationGain(state, weekendQuestion, [0.7, 0.5, 0.3]);
    expect(Math.abs(followUp)).toBeLessThan(Math.abs(baseline));
    const outdoorsPref = state.softPrefs.find((pref) => pref.feature === "lifestyle.outdoorsy");
    expect(outdoorsPref?.weight).toBeGreaterThan(0);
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
    expect(implicitKeys.some((key) => key.startsWith("triad_candidates_round1"))).toBe(true);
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
