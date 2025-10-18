import { expectedInformationGain } from "./informationGain";
import { questionBank } from "./questionBank";
import { selectNextQuestion } from "./nextQuestion";
import { exposureBalancer, epsilonGreedyInject } from "./fairness";
import { mmrDiversify, reciprocalScore } from "./reciprocalRank";
import { retrieveCandidates } from "./retrieval";
import { Candidate, ProfileState, ProposedTurn, ScoredCandidate, SlateEntry } from "./types";

const SLATE_SIZE = 3;

export interface DialogueOptions {
  candidateSampleSize?: number;
  explorationRate?: number;
}

export function proposeNextTurn(
  state: ProfileState,
  index: { addProfile(candidate: Candidate): void; query(userEmbedding: number[], k: number): Candidate[] },
  options: DialogueOptions = {}
): ProposedTurn {
  const sampleSize = options.candidateSampleSize ?? 80;
  const explorationRate = options.explorationRate ?? 0.08;
  const retrieved = retrieveCandidates(state, index, sampleSize);
  const scored = scoreCandidates(state, retrieved);
  const candidateScores = scored.map((entry) => entry.score);

  const outstandingDealbreaker = questionBank.find(
    (question) =>
      question.dealbreaker &&
      !state.askedQuestions.includes(question.id) &&
      question.when(state)
  );

  const nextQuestion = outstandingDealbreaker ?? selectNextQuestion(state, candidateScores, questionBank);
  const questionIg =
    nextQuestion && candidateScores.length ? expectedInformationGain(state, nextQuestion, candidateScores) : 0;

  const confidence = estimateConfidence(state, candidateScores);
  const shouldAskQuestion =
    Boolean(nextQuestion) &&
    (Boolean(outstandingDealbreaker) || questionIg > 0.02) &&
    confidence < 0.75;

  if (shouldAskQuestion && nextQuestion) {
    return {
      message: buildAcknowledgement(state),
      question: nextQuestion,
      confidence
    };
  }

  const diversified = mmrDiversify(scored, 0.35, SLATE_SIZE * 4);
  const balanced = exposureBalancer(diversified, inferGroup, { primary: 1, secondary: 1 });
  const injected = epsilonGreedyInject(balanced, explorationRate);
  const slateCandidates = injected.slice(0, SLATE_SIZE);

  return {
    message: buildSlateIntro(state, slateCandidates),
    slate: slateCandidates.map((entry) => toSlateEntry(entry)),
    confidence
  };
}

function scoreCandidates(state: ProfileState, candidates: Candidate[]): ScoredCandidate[] {
  return candidates
    .map((candidate) => ({
      candidate,
      score: reciprocalScore(state, candidate)
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
}

function inferGroup(candidate: Candidate): string {
  return (candidate.attributes.group as string) ?? "primary";
}

function toSlateEntry(entry: ScoredCandidate): SlateEntry {
  const extras: Record<string, unknown> = {};
  if (typeof entry.candidate.distanceKm === "number") {
    extras.distanceKm = entry.candidate.distanceKm;
  }
  if (entry.candidate.lifestyle?.smoking) {
    extras.smoking = entry.candidate.lifestyle.smoking;
  }
  return {
    id: entry.candidate.id,
    displayName: entry.candidate.displayName,
    summary: entry.candidate.summary,
    score: Number(entry.score.toFixed(3)),
    extras
  };
}

function estimateConfidence(state: ProfileState, scores: number[]): number {
  if (!scores.length) return 0.1;
  const sorted = [...scores].sort((a, b) => b - a);
  const top = sorted[0] ?? 0;
  const third = sorted[2] ?? top * 0.8;
  const spread = top - third;
  const prefConfidence =
    state.softPrefs.length === 0
      ? 0.2
      : state.softPrefs.reduce((sum, item) => sum + item.confidence, 0) / (state.softPrefs.length * 1.4);
  return clamp(0.15 + spread + prefConfidence, 0, 1);
}

function buildAcknowledgement(state: ProfileState): string {
  const parts: string[] = [];
  if (state.hardConstraints.maxDistanceKm != null) {
    parts.push(`keeping it within ~${state.hardConstraints.maxDistanceKm} km`);
  }
  if (state.hardConstraints.dealbreakers?.["lifestyle.smoking"] === "no") {
    parts.push("sticking with non-smokers");
  }
  if (state.softPrefs.some((pref) => pref.feature === "lifestyle.outdoorsy" && pref.weight > 0)) {
    parts.push("prioritising weekend adventurers");
  }
  const summary = parts.length ? `Noted: ${parts.join(", ")}.` : "Noted what you shared so far.";
  return `${summary} One more quick question to hone the next slate.`;
}

function buildSlateIntro(state: ProfileState, slate: ScoredCandidate[]): string {
  const constraints: string[] = [];
  if (state.hardConstraints.maxDistanceKm != null) {
    constraints.push(`${state.hardConstraints.maxDistanceKm} km radius`);
  }
  if (state.hardConstraints.dealbreakers?.["lifestyle.smoking"] === "no") {
    constraints.push("non-smokers");
  }
  const prefix = constraints.length ? `Keeping ${constraints.join(" & ")} in mind,` : "Based on what you've shared,";
  const countDescriptor = slate.length === 3 ? "three contrastive options" : `${slate.length} options`;
  return `${prefix} here are ${countDescriptor}—who feels closest to your vibe?`;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
