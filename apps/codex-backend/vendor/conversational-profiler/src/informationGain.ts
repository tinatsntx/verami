import { hasConfident } from "./profileState";
import { ProfileState, Question } from "./types";

type Distribution = Record<string, number>;

export const MIN_IG_TO_ASK = 0.02;

export function estimateEntropy(scores: number[]): number {
  const filtered = scores.filter((value) => value > 0);
  if (!filtered.length) return 0;
  const total = filtered.reduce((sum, value) => sum + value, 0);
  if (total === 0) return 0;
  return -filtered
    .map((value) => value / total)
    .reduce((entropy, probability) => {
      return entropy + (probability <= 0 ? 0 : probability * Math.log2(probability));
    }, 0);
}

export function predictAnswerDistribution(state: ProfileState, question: Question): Distribution {
  switch (question.kind) {
    case "single":
      return normalizeDistribution(
        Object.fromEntries(
          question.choices.map((choice) => [choice, Math.max(0.05, scoreChoice(state, question, choice))])
        )
      );
    case "triad":
      return normalizeDistribution(
        Object.fromEntries(
          question.choices.map((choice) => [choice, Math.max(0.05, scoreChoice(state, question, choice))])
        )
      );
    case "bestworst":
      return buildBestWorstDistribution(state, question);
    default:
      return {};
  }
}

export function expectedInformationGain(
  state: ProfileState,
  question: Question,
  candidateScores: number[]
): number {
  if (!candidateScores.length) return 0;
  const unresolved = question.reveals.some((reveal) =>
    !hasConfident(state, reveal.feature, reveal.confidenceBoost ?? 0.7)
  );
  if (!unresolved) {
    return 0;
  }
  const baseEntropy = estimateEntropy(candidateScores);
  if (baseEntropy === 0) return 0;

  const distribution = predictAnswerDistribution(state, question);
  const entries = Object.entries(distribution);
  if (!entries.length) return 0;

  return baseEntropy - entries.reduce((conditionalEntropy, [answerKey, probability]) => {
    if (probability <= 0) return conditionalEntropy;
    const adjustedScores = adjustScores(candidateScores, question, answerKey);
    const entropy = estimateEntropy(adjustedScores);
    return conditionalEntropy + probability * entropy;
  }, 0);
}

function buildBestWorstDistribution(state: ProfileState, question: Question): Distribution {
  const choiceWeights = question.choices.map((choice) => Math.max(0.05, scoreChoice(state, question, choice)));
  const total = choiceWeights.reduce((sum, value) => sum + value, 0);
  const normalized = choiceWeights.map((value) => value / total);
  const entries: Distribution = {};
  question.choices.forEach((choice, index) => {
    // pair each best with the least likely choice as worst; avoids combinatorial explosion
    const worstIndex = findLowestIndex(normalized, index);
    const worstChoice = question.choices[worstIndex];
    const key = `${choice}|${worstChoice}`;
    entries[key] = Math.max(0.01, normalized[index]);
  });
  return normalizeDistribution(entries);
}

function findLowestIndex(values: number[], excludeIndex: number): number {
  let lowest = Number.POSITIVE_INFINITY;
  let lowestIndex = 0;
  values.forEach((value, index) => {
    if (index === excludeIndex) return;
    if (value < lowest) {
      lowest = value;
      lowestIndex = index;
    }
  });
  return lowestIndex;
}

function adjustScores(scores: number[], question: Question, answerKey: string): number[] {
  if (!scores.length) return scores;
  const signature = buildAnswerSignature(question, answerKey);
  const baseHash = hash(answerKey + question.id);
  return scores.map((score, index) => {
    const modulation = Math.sin(baseHash + index * 0.37) * signature.magnitude;
    const adjusted = score * (1 + modulation);
    return adjusted > 0 ? adjusted : score * 0.2;
  });
}

function buildAnswerSignature(question: Question, answerKey: string) {
  if (question.kind === "bestworst") {
    const [best, worst] = answerKey.split("|");
    let weight = 0;
    question.choices.forEach((choice, index) => {
      if (choice === best) {
        weight += Math.abs(question.reveals[index]?.weight ?? 0);
      } else if (choice === worst) {
        weight += Math.abs(question.reveals[index]?.weight ?? 0);
      }
    });
    return { magnitude: clamp(weight * 0.15, 0.05, 0.4) };
  }
  const baseWeight = question.reveals.reduce((total, reveal) => total + Math.abs(reveal.weight), 0);
  return { magnitude: clamp(baseWeight * 0.1, 0.05, 0.35) };
}

function scoreChoice(state: ProfileState, question: Question, choice: string): number {
  let score = 0.25;
  question.reveals.forEach((reveal, index) => {
    const softPref = state.softPrefs.find((pref) => pref.feature === reveal.feature);
    if (!softPref) return;
    if (question.kind === "bestworst" && question.choices[index] === choice) {
      score += softPref.weight * softPref.confidence;
    } else if (question.kind !== "bestworst") {
      score += softPref.weight * softPref.confidence;
    }
  });
  return Math.max(0.05, Math.abs(score));
}

function normalizeDistribution(dist: Distribution): Distribution {
  const total = Object.values(dist).reduce((sum, value) => sum + value, 0);
  if (!total) return dist;
  return Object.fromEntries(
    Object.entries(dist).map(([key, value]) => [key, value / total])
  );
}

function hash(input: string): number {
  let hashed = 0;
  for (let i = 0; i < input.length; i += 1) {
    hashed = (hashed << 5) - hashed + input.charCodeAt(i);
    hashed |= 0;
  }
  return Math.abs(hashed) / 97;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
