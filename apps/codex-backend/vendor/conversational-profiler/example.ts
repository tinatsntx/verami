import {
  InMemoryTwoTowerIndex,
  applyAnswer,
  initFromForm,
  proposeNextTurn,
  questionBank
} from "./src";
import { Answer, Candidate, ProfileState, Question } from "./src/types";

const index = new InMemoryTwoTowerIndex();
const catalog = buildCatalog();
catalog.forEach((candidate) => index.addProfile(candidate));

let state: ProfileState = initFromForm({
  seeking: ["women"],
  ageRange: [28, 38],
  maxDistanceKm: 25,
  lifestyle: { smoking: "no", drinking: "sometimes" },
  preferences: { outdoorsy: 0.8 }
});

console.log("Initial state:", {
  hardConstraints: state.hardConstraints,
  softPrefs: state.softPrefs
});

for (let round = 0; round < 3; round += 1) {
  const turn = proposeNextTurn(state, index, { candidateSampleSize: 30 });
  if (turn.question) {
    console.log(`\nAssistant: ${turn.message}`);
    console.log(`Question (${turn.question.kind}): ${turn.question.text}`);
    const answer = simulateAnswer(turn.question);
    console.log("User answer:", answer);
    state = applyAnswer(state, answer);
  } else if (turn.slate) {
    console.log(`\nAssistant: ${turn.message}`);
    turn.slate.forEach((entry, idx) => {
      console.log(
        `  Option ${idx + 1}: ${entry.displayName} (${entry.summary}) - reciprocal score ${entry.score}`
      );
    });
    break;
  }
}

if (!questionBank.some((question) => !state.askedQuestions.includes(question.id))) {
  const finalTurn = proposeNextTurn(state, index, { candidateSampleSize: 30 });
  if (finalTurn.slate) {
    console.log("\nFinal slate:");
    finalTurn.slate.forEach((entry, idx) => {
      console.log(
        `  ${idx + 1}. ${entry.displayName} - ${entry.summary} (score ${entry.score})`
      );
    });
  }
}

function simulateAnswer(question: Question): Answer {
  if (question.kind === "single") {
    // pick the first option for demo purposes
    return { question, choice: question.choices[0] };
  }
  if (question.kind === "bestworst") {
    return { question, best: question.choices[0], worst: question.choices[question.choices.length - 1] };
  }
  if (question.kind === "triad") {
    return { question, choice: "B" };
  }
  return { question, choice: question.choices[0] };
}

function buildCatalog(): Candidate[] {
  const templates: Array<{
    id: string;
    name: string;
    age: number;
    distance: number;
    summary: string;
    lifestyle: { smoking: string; weekend: string };
    group: string;
  }> = [
    { id: "cand-1", name: "Jordan", age: 32, distance: 6, summary: "Weekend trail runner and coffee nerd.", lifestyle: { smoking: "no", weekend: "outdoors" }, group: "primary" },
    { id: "cand-2", name: "Tashi", age: 34, distance: 12, summary: "Museum docent, loves live jazz.", lifestyle: { smoking: "no", weekend: "culture" }, group: "primary" },
    { id: "cand-3", name: "Morgan", age: 30, distance: 20, summary: "Climber who also enjoys quiet dinners.", lifestyle: { smoking: "no", weekend: "outdoors" }, group: "primary" },
    { id: "cand-4", name: "Ray", age: 36, distance: 28, summary: "Food truck explorer and home chef.", lifestyle: { smoking: "social", weekend: "home" }, group: "secondary" },
    { id: "cand-5", name: "Alex", age: 29, distance: 18, summary: "Dog foster volunteer who paints in spare time.", lifestyle: { smoking: "no", weekend: "mixed" }, group: "primary" },
    { id: "cand-6", name: "Samira", age: 33, distance: 10, summary: "DJ nights + Sunday hikes.", lifestyle: { smoking: "no", weekend: "nightlife" }, group: "secondary" },
    { id: "cand-7", name: "Priya", age: 35, distance: 4, summary: "Strategy consultant who plans group hikes.", lifestyle: { smoking: "no", weekend: "outdoors" }, group: "primary" },
    { id: "cand-8", name: "Casey", age: 31, distance: 22, summary: "Writer, cat parent, improv fan.", lifestyle: { smoking: "no", weekend: "culture" }, group: "secondary" },
    { id: "cand-9", name: "Jamie", age: 33, distance: 9, summary: "Urban gardener and coffee lab experimenter.", lifestyle: { smoking: "no", weekend: "home" }, group: "primary" },
    { id: "cand-10", name: "Blair", age: 37, distance: 16, summary: "Triathlete who loves road trips.", lifestyle: { smoking: "no", weekend: "outdoors" }, group: "primary" }
  ];

  return templates.map((template) => ({
    id: template.id,
    displayName: template.name,
    summary: template.summary,
    age: template.age,
    distanceKm: template.distance,
    lifestyle: { smoking: template.lifestyle.smoking },
    attributes: {
      lifestyle: {
        smoking: template.lifestyle.smoking,
        weekend: template.lifestyle.weekend
      },
      values: {
        outdoorsy: template.lifestyle.weekend === "outdoors" ? 1 : 0,
        culture: template.lifestyle.weekend === "culture" ? 1 : 0,
        nightlife: template.lifestyle.weekend === "nightlife" ? 1 : 0,
        homebody: template.lifestyle.weekend === "home" ? 1 : 0
      },
      group: template.group
    },
    embedding: generateEmbedding(template.id),
    attractivenessWeights: [
      { feature: "lifestyle.outdoorsy", weight: biasTowards(template.lifestyle.weekend), confidence: 0.6 },
      { feature: "values.pet_flexible", weight: 0.2, confidence: 0.3 }
    ]
  }));
}

function generateEmbedding(id: string): number[] {
  const vector: number[] = [];
  let hashValue = 0;
  for (let i = 0; i < id.length; i += 1) {
    hashValue = (hashValue << 5) - hashValue + id.charCodeAt(i);
    hashValue |= 0;
  }
  for (let i = 0; i < 12; i += 1) {
    hashValue = (hashValue * 1103515245 + 12345) % 2 ** 31;
    vector.push(((hashValue % 1000) - 500) / 500);
  }
  return vector;
}

function biasTowards(weekend: string): number {
  switch (weekend) {
    case "outdoors":
      return 0.9;
    case "culture":
      return 0.5;
    case "nightlife":
      return 0.4;
    default:
      return 0.3;
  }
}
