
import {
  estimateEntropy,
  predictAnswerDistribution,
  expectedInformationGain,
} from "../src/informationGain";
import { ProfileState, Question } from "../src/types";

describe("estimateEntropy", () => {
  it("returns 0 for empty array", () => {
    expect(estimateEntropy([])).toBe(0);
  });

  it("filters out non-positive values and calculates entropy", () => {
    expect(estimateEntropy([0, -1, 10, 10])).toBeCloseTo(1);
  });

  it("returns 0 if total is 0", () => {
    expect(estimateEntropy([0, 0, -5])).toBe(0);
  });

  it("handles single positive value", () => {
    expect(estimateEntropy([5])).toBeCloseTo(0);
  });

  it("calculates entropy correctly for uniform distribution", () => {
    expect(estimateEntropy([1, 1, 1, 1])).toBeCloseTo(2);
  });

  it("calculates entropy correctly for non-uniform distribution", () => {
    expect(estimateEntropy([10, 30])).toBeCloseTo(0.811278);
  });
});

describe("predictAnswerDistribution", () => {
  const dummyState: ProfileState = {
    hardConstraints: {},
    softPrefs: [],
    latentVector: [],
    askedQuestions: [],
    evidenceLog: [],
    implicitSignals: {},
    runtime: {},
  };

  it("returns empty object for unknown question kind", () => {
    const q = { kind: "unknown", choices: ["A"] } as unknown as Question;
    expect(predictAnswerDistribution(dummyState, q)).toEqual({});
  });

  it("predicts uniform distribution when no softPrefs match (single)", () => {
    const q: Question = {
      id: "q1",
      kind: "single",
      text: "Q1",
      choices: ["A", "B", "C"],
      reveals: [{ feature: "test", weight: 1 }],
      depends_on: [],
      when: () => true,
    };
    const dist = predictAnswerDistribution(dummyState, q);
    expect(dist["A"]).toBeCloseTo(0.3333);
    expect(dist["B"]).toBeCloseTo(0.3333);
    expect(dist["C"]).toBeCloseTo(0.3333);
  });

  it("predicts uniform distribution when no softPrefs match (triad)", () => {
    const q: Question = {
      id: "q2",
      kind: "triad",
      text: "Q2",
      choices: ["A", "B", "C"],
      reveals: [{ feature: "test", weight: 1 }],
      depends_on: [],
      when: () => true,
    };
    const dist = predictAnswerDistribution(dummyState, q);
    expect(dist["A"]).toBeCloseTo(0.3333);
    expect(dist["B"]).toBeCloseTo(0.3333);
    expect(dist["C"]).toBeCloseTo(0.3333);
  });

  it("predicts pairs distribution for bestworst", () => {
    const q: Question = {
      id: "q3",
      kind: "bestworst",
      text: "Q3",
      choices: ["A", "B", "C"],
      reveals: [{ feature: "test", weight: 1 }],
      depends_on: [],
      when: () => true,
    };
    const dist = predictAnswerDistribution(dummyState, q);
    expect(Object.keys(dist).length).toBe(3);
    expect(Object.values(dist).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it("biases towards user's soft prefs for bestworst questions", () => {
    const state: ProfileState = {
      ...dummyState,
      softPrefs: [{ feature: "featA", weight: 1, confidence: 1 }],
    };
    const q: Question = {
      id: "q4",
      kind: "bestworst",
      text: "Q4",
      choices: ["A", "B"],
      reveals: [
        { feature: "featA", weight: 1 },
        { feature: "featB", weight: 1 },
      ],
      depends_on: [],
      when: () => true,
    };
    // For bestworst, scoreChoice uses the specific choice's index:
    // Choice A is at index 0, matches "featA" reveal
    // Choice B is at index 1, matches "featB" reveal (no softPref)
    //
    // Base score is 0.25.
    // Choice A score: 0.25 + (1 * 1) = 1.25
    // Choice B score: 0.25 + 0 = 0.25
    // Total = 1.5
    // Choice weights are 1.25/1.5 (A) and 0.25/1.5 (B).
    // BWD: entries[A|B] = A weight, entries[B|A] = B weight
    // A|B = ~0.833, B|A = ~0.166
    const dist = predictAnswerDistribution(state, q);
    expect(dist["A|B"]).toBeGreaterThan(dist["B|A"]);
    expect(dist["A|B"]).toBeCloseTo(1.25 / 1.5);
    expect(dist["B|A"]).toBeCloseTo(0.25 / 1.5);
  });
});

describe("expectedInformationGain", () => {
  const dummyState: ProfileState = {
    hardConstraints: {},
    softPrefs: [],
    latentVector: [],
    askedQuestions: [],
    evidenceLog: [],
    implicitSignals: {},
    runtime: {},
  };

  it("returns 0 if candidateScores are empty", () => {
    const q: Question = {
      id: "q1",
      kind: "single",
      text: "Q1",
      choices: ["A"],
      reveals: [{ feature: "test", weight: 1 }],
      depends_on: [],
      when: () => true,
    };
    expect(expectedInformationGain(dummyState, q, [])).toBe(0);
  });

  it("returns 0 if all reveals are already resolved", () => {
    const state: ProfileState = {
      ...dummyState,
      hardConstraints: {
        "test": "yes",
      },
    };
    const q: Question = {
      id: "q2",
      kind: "single",
      text: "Q2",
      choices: ["A"],
      reveals: [{ feature: "hard.test", weight: 1 }],
      depends_on: [],
      when: () => true,
    };
    expect(expectedInformationGain(state, q, [1, 1])).toBe(0);
  });

  it("returns 0 if base entropy is 0", () => {
    const q: Question = {
      id: "q3",
      kind: "single",
      text: "Q3",
      choices: ["A"],
      reveals: [{ feature: "unresolved", weight: 1 }],
      depends_on: [],
      when: () => true,
    };
    expect(expectedInformationGain(dummyState, q, [1])).toBe(0);
  });

  it("calculates positive information gain for valid unresolved question", () => {
    const q: Question = {
      id: "q4",
      kind: "single",
      text: "Q4",
      choices: ["A", "B"],
      reveals: [{ feature: "unresolved", weight: 1 }],
      depends_on: [],
      when: () => true,
    };
    const scores = [1, 1, 1, 1];
    const ig = expectedInformationGain(dummyState, q, scores);
    expect(ig).toBeGreaterThan(0);
  });
});
