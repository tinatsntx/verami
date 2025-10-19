import {
  InMemoryTwoTowerIndex,
  applyAnswer,
  initFromForm,
  proposeNextTurn
} from "../src";
import { Answer, Candidate, ProfileState, Question } from "../src/types";

describe("end-to-end dialogue flow", () => {
  it("stops asking once information gain falls below the minimum and surfaces a slate", () => {
    const index = new InMemoryTwoTowerIndex();
    buildCatalog().forEach((candidate) => index.addProfile(candidate));

    let state: ProfileState = initFromForm({
      seeking: ["women"],
      ageRange: [28, 38],
      maxDistanceKm: 15,
      lifestyle: { smoking: "no" },
      relationshipIntent: "serious"
    });

    const asked: string[] = [];
    let turnCount = 0;
    while (turnCount < 6) {
      const turn = proposeNextTurn(state, index, { candidateSampleSize: 25 });
      if (turn.question) {
        expect(turn.message).toMatch(/Confidence/i);
        expect(asked).not.toContain(turn.question.id);
        asked.push(turn.question.id);
        state = applyAnswer(state, respond(turn.question));
      } else if (turn.slate) {
        expect(turn.message).toMatch(/Confidence/i);
        expect(turn.slate.length).toBe(3);
        const ids = turn.slate.map((entry) => entry.id);
        expect(new Set(ids).size).toBe(ids.length);
        return;
      }
      turnCount += 1;
    }

    const finalTurn = proposeNextTurn(state, index, { candidateSampleSize: 25 });
    expect(finalTurn.slate?.length).toBe(3);
  });
});

function respond(question: Question): Answer {
  if (question.kind === "single") {
    return { question, choice: pickSingleChoice(question) };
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

function pickSingleChoice(question: Question): string {
  switch (question.id) {
    case "dealbreaker_distance":
      return "<=25 km";
    case "dealbreaker_smoking":
      return "Matches must be non-smokers";
    case "dealbreaker_children":
      return "Open or unsure";
    case "intent_level":
      return "Actively seeking a committed partner";
    case "relationship_pace":
      return "Prefer a steady build";
    case "social_energy":
      return "Ambivert";
    case "chronotype":
      return "Flexible depending on the week";
    case "pets_policy":
      return "Open either way";
    case "travel_frequency":
      return "Quarterly trips";
    case "fitness_rhythm":
      return "A few times a week";
    default:
      return question.choices[0];
  }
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
