import {
  InMemoryTwoTowerIndex,
  formatDistance,
  initFromForm,
  proposeNextTurn,
  type Candidate,
  type ProfileState
} from "../src";

function buildHighConfidenceState(): ProfileState {
  const state = initFromForm({
    maxDistanceKm: 30,
    relationshipIntent: "serious",
    seeking: ["women"],
    dealbreakers: { lifestyle: { smoking: "no" } }
  });
  state.hardConstraints = {
    ...state.hardConstraints,
    maxDistanceKm: 30,
    ageRange: [35, 55],
    dealbreakers: {
      ...(state.hardConstraints.dealbreakers ?? {}),
      "lifestyle.smoking": "no"
    }
  };
  state.softPrefs = [
    { feature: "lifestyle.outdoorsy", weight: 1.1, confidence: 0.95 },
    { feature: "values.depth", weight: 0.9, confidence: 0.9 }
  ];
  state.latentVector = Array(12).fill(0.75);
  state.askedQuestions = [
    "dealbreaker_orientation",
    "dealbreaker_age_range",
    "dealbreaker_distance",
    "dealbreaker_smoking",
    "weekend_style_maxdiff"
  ];
  return state;
}

function buildCandidate(overrides: Partial<Candidate>): Candidate {
  return {
    id: "candidate",
    displayName: "Candidate",
    summary: "Test candidate",
    age: 42,
    distanceKm: 5,
    lifestyle: { smoking: "no" },
    attributes: {
      lifestyle: { smoking: "no", outdoorsy: "match" },
      values: { depth: "match" }
    },
    embedding: Array(12).fill(0.8),
    attractivenessWeights: [
      { feature: "lifestyle.outdoorsy", weight: 1, confidence: 0.9 },
      { feature: "values.depth", weight: 0.9, confidence: 0.8 }
    ],
    ...overrides
  };
}

function buildIndex(): InMemoryTwoTowerIndex {
  const index = new InMemoryTwoTowerIndex();
  index.addProfile(buildCandidate({ id: "top", distanceKm: 2 }));
  index.addProfile(buildCandidate({ id: "nearby", distanceKm: 12, age: 44 }));
  index.addProfile(buildCandidate({ id: "distant", distanceKm: 45, age: 50 }));
  return index;
}

describe("profiler flow safeguards", () => {
  it("formats distance miles-first with kilometer context", () => {
    expect(formatDistance(39)).toBe("24 mi (39 km)");
    expect(formatDistance(0.5)).toBe("1 mi (1 km)");
  });

  it("boosts confidence above 78% when signals stack", () => {
    const state = buildHighConfidenceState();
    const index = buildIndex();
    const turn = proposeNextTurn(state, index);
    const confidence = typeof turn.meta?.confidence === "number" ? turn.meta.confidence : 0;
    expect(confidence).toBeGreaterThan(0.78);
  });

  it("stops asking triad questions once the top match is strong", () => {
    const state = buildHighConfidenceState();
    const index = buildIndex();
    const turn = proposeNextTurn(state, index);
    expect(turn.question).toBeUndefined();
    expect(turn.meta?.stopReason === "confidence_target_met" || turn.meta?.stopReason === "confidence_target_met_low_slate").toBe(
      true
    );
  });

  it("does not emit repeat questions once the flow is closed", () => {
    const state = buildHighConfidenceState();
    const index = buildIndex();
    const first = proposeNextTurn(state, index);
    expect(first.question).toBeUndefined();
    expect(first.meta?.flowClosed).toBe(true);
    const second = proposeNextTurn(state, index);
    expect(second.question).toBeUndefined();
    expect(second.meta?.stopReason).toBe(first.meta?.stopReason);
    expect(second.meta?.flowClosed).toBe(true);
  });
});

