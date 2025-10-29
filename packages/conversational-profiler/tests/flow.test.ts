import {
  InMemoryTwoTowerIndex,
  formatDistance,
  initFromForm,
  proposeNextTurn,
  reciprocalScore,
  type Candidate,
  type ProfileState,
  type ScoredCandidate
} from "../src";
import {
  pickNextQuestion,
  type Traits,
  type ActiveState,
  type TopN,
  type Candidate as ActiveCandidate
} from "../src/active";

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

function buildScoredPool(state: ProfileState): ScoredCandidate[] {
  const pool: Candidate[] = [
    buildCandidate({ id: "scored-top", distanceKm: 6, age: 34 }),
    buildCandidate({ id: "scored-mid", distanceKm: 18, age: 37 }),
    buildCandidate({ id: "scored-alt", distanceKm: 32, age: 41 })
  ];
  return pool
    .map((candidate) => ({
      candidate,
      score: reciprocalScore(state, candidate)
    }))
    .sort((a, b) => b.score - a.score);
}

function kmToMiles(value: number | undefined): number | undefined {
  if (typeof value !== "number") return undefined;
  return Math.round(value * 0.621371);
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
      distanceMiles: kmToMiles(candidate.distanceKm),
      smoking: candidate.lifestyle?.smoking
    }
  }));

  const traits: Traits = {};
  const distanceMiles = kmToMiles(profile.hardConstraints.maxDistanceKm);
  if (typeof distanceMiles === "number") {
    traits.distance_flex = { value: distanceMiles, confidence: 0.5 };
  }
  const smoking = profile.hardConstraints.dealbreakers?.["lifestyle.smoking"];
  if (typeof smoking === "string") {
    traits.smoking = { value: smoking === "no" ? "no" : smoking, confidence: 0.45 };
  }
  traits.relationship_intent = traits.relationship_intent ?? { value: "serious", confidence: 0.4 };

  const baseState: ActiveState = {
    askedQuestions: [...(profile.askedQuestions ?? [])],
    candidatePool,
    userTraits: traits,
    targetConfidence: 0.78,
    K: 3,
    ...overrides
  };

  if (overrides.userTraits) {
    baseState.userTraits = overrides.userTraits;
  }

  if (overrides.askedQuestions) {
    baseState.askedQuestions = overrides.askedQuestions;
  }

  return baseState;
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

  it("active engine prioritises questions that lift reciprocal@K", () => {
    const state = initFromForm({
      maxDistanceKm: 40,
      relationshipIntent: "serious",
      lifestyle: { smoking: "no" }
    });
    const scored = buildScoredPool(state);
    const activeState = toActiveState(state, scored, { targetConfidence: 0.78, K: 3 });
    const active = pickNextQuestion(activeState, { eps: 0.01 }, { topN: stubTopN });
    expect(active.expectedLift).toBeGreaterThanOrEqual(0);
    if (active.stop) {
      expect(active.stopReason).toBe("low_information_gain");
    } else {
      expect(active.id.length).toBeGreaterThan(0);
    }
  });

  it("stops asking triad questions once the top match is strong", () => {
    const state = buildHighConfidenceState();
    const index = buildIndex();
    const turn = proposeNextTurn(state, index);
    expect(turn.question).toBeUndefined();
    expect(
      turn.meta?.stopReason === "confidence_target_met" ||
        turn.meta?.stopReason === "confidence_target_met_low_slate"
    ).toBe(true);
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

  it("halts active questioning when expected lift is below epsilon or confidence target met", () => {
    const state = buildHighConfidenceState();
    const scored = buildScoredPool(state);
    const confidentState = toActiveState(state, scored, {
      userTraits: {
        distance_flex: { value: 10, confidence: 0.95 },
        smoking: { value: "no", confidence: 0.95 },
        relationship_intent: { value: "serious", confidence: 0.95 }
      }
    });
    const confident = pickNextQuestion(confidentState);
    expect(confident.stop).toBe(true);
    expect(confident.stopReason).toBe("confidence_target_met");

    const limited = pickNextQuestion(toActiveState(state, scored), { eps: 0.5 }, { topN: stubTopN });
    expect(limited.stop).toBe(true);
    expect(limited.stopReason).toBe("low_information_gain");
  });
});


const stubTopN: TopN = (userTraits: Traits, candidates: ActiveCandidate[], K: number) => {
  const distFlex = Number(userTraits?.distance_flex?.value ?? 25);
  const smokingPref = userTraits?.smoking?.value ?? "any";

  const scored = candidates.map((candidate) => {
    const d = Number(candidate.metadata?.distanceMiles ?? 999);
    const base = 0.4;
    const distBoost = d <= distFlex ? 0.4 : Math.max(0, 0.4 - 0.004 * (d - distFlex));
    let smokeBoost = 0;
    if (smokingPref === "no") smokeBoost = candidate.metadata?.smoking === "no" ? 0.25 : -0.15;
    else if (smokingPref === "sometimes") smokeBoost = candidate.metadata?.smoking !== "yes" ? 0.1 : -0.05;
    const rec = clampScore(base + distBoost + smokeBoost);
    return { id: candidate.id, score: { reciprocal: rec } };
  });

  return scored.sort((a, b) => b.score.reciprocal - a.score.reciprocal).slice(0, K);
};

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return Number(value.toFixed(4));
}

