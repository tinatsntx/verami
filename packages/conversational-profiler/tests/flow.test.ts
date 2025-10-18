import {
  InMemoryTwoTowerIndex,
  applyAnswer,
  initFromForm,
  proposeNextTurn
} from "../src";
import { Answer, Candidate, ProfileState, Question } from "../src/types";

describe("end-to-end dialogue flow", () => {
  it("collects at most three questions before surfacing a slate", () => {
    const index = new InMemoryTwoTowerIndex();
    buildCatalog().forEach((candidate) => index.addProfile(candidate));

    let state: ProfileState = initFromForm({
      seeking: ["women"],
      ageRange: [28, 38],
      lifestyle: { smoking: "no" }
    });

    const asked: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const turn = proposeNextTurn(state, index, { candidateSampleSize: 25 });
      if (turn.question) {
        expect(asked).not.toContain(turn.question.id);
        asked.push(turn.question.id);
        state = applyAnswer(state, respond(turn.question));
      } else if (turn.slate) {
        expect(turn.slate.length).toBe(3);
        const ids = turn.slate.map((entry) => entry.id);
        expect(new Set(ids).size).toBe(ids.length);
        return;
      }
    }

    const finalTurn = proposeNextTurn(state, index, { candidateSampleSize: 25 });
    expect(finalTurn.slate?.length).toBe(3);
    expect(asked.length).toBeLessThanOrEqual(3);
  });
});

function respond(question: Question): Answer {
  if (question.kind === "single") {
    if (question.id === "dealbreaker_distance") {
      return { question, choice: "≤25 km" };
    }
    if (question.id === "dealbreaker_smoking") {
      return { question, choice: "Yes" };
    }
    return { question, choice: question.choices[0] };
  }
  if (question.kind === "bestworst") {
    return {
      question,
      best: question.choices[0],
      worst: question.choices[question.choices.length - 1]
    };
  }
  return { question, choice: "B" };
}

function buildCatalog(): Candidate[] {
  return [
    createCandidate("cand-1", "Jordan", 32, 6, "outdoors", "primary"),
    createCandidate("cand-2", "Tashi", 34, 12, "culture", "primary"),
    createCandidate("cand-3", "Morgan", 31, 18, "outdoors", "secondary"),
    createCandidate("cand-4", "Sydney", 35, 8, "nightlife", "primary"),
    createCandidate("cand-5", "Avery", 33, 16, "home", "secondary"),
    createCandidate("cand-6", "Kai", 30, 20, "mixed", "primary"),
    createCandidate("cand-7", "Rowan", 29, 10, "outdoors", "secondary"),
    createCandidate("cand-8", "Noor", 36, 14, "culture", "primary")
  ];
}

function createCandidate(
  id: string,
  name: string,
  age: number,
  distanceKm: number,
  weekendStyle: string,
  group: string
): Candidate {
  return {
    id,
    displayName: name,
    summary: `${weekendStyle} enthusiast`,
    age,
    distanceKm,
    lifestyle: { smoking: "no" },
    attributes: {
      lifestyle: {
        smoking: "no",
        weekend: weekendStyle
      },
      values: {
        outdoorsy: weekendStyle === "outdoors" ? 1 : 0,
        culture: weekendStyle === "culture" ? 1 : 0,
        nightlife: weekendStyle === "nightlife" ? 1 : 0,
        homebody: weekendStyle === "home" ? 1 : 0
      },
      group
    },
    embedding: makeEmbedding(id),
    attractivenessWeights: [
      { feature: "lifestyle.outdoorsy", weight: weekendStyle === "outdoors" ? 0.9 : 0.3, confidence: 0.5 }
    ]
  };
}

function makeEmbedding(id: string): number[] {
  const vector: number[] = [];
  let seed = 0;
  for (let i = 0; i < id.length; i += 1) {
    seed = (seed << 5) - seed + id.charCodeAt(i);
    seed |= 0;
  }
  for (let i = 0; i < 12; i += 1) {
    seed = (seed * 48271 + 1) % 2 ** 31;
    vector.push(((seed % 1000) - 500) / 500);
  }
  return vector;
}
