import { expectedInformationGain } from "./informationGain";
import { questionBank } from "./questionBank";
import { selectNextQuestion } from "./nextQuestion";
import { exposureBalancer, epsilonGreedyInject } from "./fairness";
import { mmrDiversify, reciprocalScore } from "./reciprocalRank";
import { retrieveCandidates } from "./retrieval";
import { Candidate, ProfileState, ProposedTurn, ScoredCandidate, SlateEntry } from "./types";

export const SLATE_SIZE = 3;
export const MAX_QUESTIONS = 6;
export const CONFIDENCE_TARGET = 0.72;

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
  const askedCount = state.askedQuestions.length;
  const shouldAskQuestion =
    Boolean(nextQuestion) &&
    askedCount < MAX_QUESTIONS &&
    (Boolean(outstandingDealbreaker) || questionIg > 0.02) &&
    confidence < CONFIDENCE_TARGET;

  if (shouldAskQuestion && nextQuestion) {
    return {
      message: buildAcknowledgement(state, askedCount + 1),
      question: nextQuestion,
      meta: { confidence }
    };
  }

  const diversified = mmrDiversify(scored, 0.35, SLATE_SIZE * 4);
  const balanced = exposureBalancer(diversified, inferGroup, { primary: 1, secondary: 1 });
  const injected = epsilonGreedyInject(balanced, explorationRate);
  const slateCandidates = injected.slice(0, SLATE_SIZE);

  return {
    message: buildSlateIntro(state, slateCandidates, askedCount, confidence),
    slate: slateCandidates.map((entry) => toSlateEntry(entry)),
    meta: { confidence }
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

  const slate: SlateEntry = {
    id: entry.candidate.id,
    displayName: entry.candidate.displayName,
    summary: entry.candidate.summary,
    age: entry.candidate.age,
    photoUrl: entry.candidate.photoUrl,
    extras: Object.keys(extras).length ? extras : undefined
  };

  if (Number.isFinite(entry.score)) {
    slate.score = Number(entry.score.toFixed(3));
  }

  return slate;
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

function buildAcknowledgement(state: ProfileState, questionNumber: number): string {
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
  const remainingHint =
    questionNumber >= MAX_QUESTIONS
      ? "This is the last calibration question."
      : `Quick question ${questionNumber} of ${MAX_QUESTIONS} to sharpen the next slate.`;
  return `${summary} ${remainingHint}`;
}

function buildSlateIntro(
  state: ProfileState,
  slate: ScoredCandidate[],
  askedCount: number,
  confidence: number
): string {
  const constraints: string[] = [];
  if (state.hardConstraints.maxDistanceKm != null) {
    constraints.push(`${state.hardConstraints.maxDistanceKm} km radius`);
  }
  if (state.hardConstraints.dealbreakers?.["lifestyle.smoking"] === "no") {
    constraints.push("non-smokers");
  }
  const prefix = constraints.length ? `Keeping ${constraints.join(" & ")} in mind,` : "Based on what you've shared,";
  const countDescriptor = slate.length === 3 ? "three contrastive options" : `${slate.length} options`;
  const confidenceHint =
    confidence >= CONFIDENCE_TARGET
      ? "We're confident enough to recommend from here."
      : `Still calibrating (confidence ${Math.round(confidence * 100)}%).`;
  const questionHint =
    askedCount >= MAX_QUESTIONS ? "We've covered our high-signal questions." : `We've logged ${askedCount} quick preferences.`;
  return `${prefix} here are ${countDescriptor} - who feels closest to your vibe? ${confidenceHint} ${questionHint}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
