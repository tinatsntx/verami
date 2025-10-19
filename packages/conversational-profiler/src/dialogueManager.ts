import { MIN_IG_TO_ASK, expectedInformationGain } from "./informationGain";
import { questionBank } from "./questionBank";
import { selectNextQuestion } from "./nextQuestion";
import { exposureBalancer, epsilonGreedyInject } from "./fairness";
import { mmrDiversify, reciprocalScore } from "./reciprocalRank";
import { retrieveCandidates } from "./retrieval";
import { Candidate, FeatureWeight, ProfileState, ProposedTurn, ScoredCandidate, SlateEntry } from "./types";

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

  const nextQuestion = selectNextQuestion(state, candidateScores, questionBank);
  const questionIg =
    nextQuestion && candidateScores.length ? expectedInformationGain(state, nextQuestion, candidateScores) : 0;
  const isDealbreaker = nextQuestion?.dealbreaker ?? false;

  const confidence = estimateConfidence(state, candidateScores);
  const askedCount = state.askedQuestions.length;
  const reflection = buildReflection(state, confidence);
  const nextQuestionNumber = askedCount + 1;
  const shouldAskQuestion =
    Boolean(nextQuestion) &&
    askedCount < MAX_QUESTIONS &&
    (isDealbreaker || confidence < CONFIDENCE_TARGET) &&
    (isDealbreaker || questionIg >= MIN_IG_TO_ASK);

  if (shouldAskQuestion && nextQuestion) {
    return {
      message: appendQuestionProgress(reflection, nextQuestionNumber),
      question: nextQuestion,
      meta: { confidence }
    };
  }

  const diversified = mmrDiversify(scored, 0.35, SLATE_SIZE * 4);
  const balanced = exposureBalancer(diversified, inferGroup, { primary: 1, secondary: 1 });
  const injected = epsilonGreedyInject(balanced, explorationRate);
  const slateCandidates = injected.slice(0, SLATE_SIZE);

  return {
    message: buildSlateMessage(state, slateCandidates, askedCount, confidence, reflection),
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

function buildReflection(state: ProfileState, confidence: number): string {
  const fragments: string[] = [];
  if (typeof state.hardConstraints.maxDistanceKm === "number") {
    fragments.push(`keeping intros within ~${state.hardConstraints.maxDistanceKm} km`);
  }
  const smoking = readDealbreakerValue(state, "lifestyle.smoking");
  if (typeof smoking === "string") {
    if (smoking === "no") {
      fragments.push("non-smokers only");
    } else if (smoking === "social") {
      fragments.push("okay with social smokers");
    }
  }
  const kidsPreference = readDealbreakerValue(state, "family.wantsKids");
  if (typeof kidsPreference === "string") {
    if (kidsPreference === "yes") {
      fragments.push("wants future kids");
    } else if (kidsPreference === "no") {
      fragments.push("aiming for a kid-free match");
    } else if (kidsPreference === "open") {
      fragments.push("open on future kids");
    }
  }
  const intent = typeof state.hardConstraints.intent === "string" ? state.hardConstraints.intent : null;
  if (intent === "serious" || intent === "committed") {
    fragments.push("seeking a serious partnership");
  } else if (intent === "casual") {
    fragments.push("keeping things casual");
  }
  const highlights = describePreferenceHighlights(state);
  fragments.push(...highlights);

  const base = fragments.length ? fragments.join(", ") : "still learning your vibe";
  const sentence = base.charAt(0).toUpperCase() + base.slice(1);
  return `${sentence}. Confidence ${Math.round(confidence * 100)}%.`;
}

function appendQuestionProgress(reflection: string, questionNumber: number): string {
  const trimmed = reflection.trim();
  const progress =
    questionNumber >= MAX_QUESTIONS
      ? "Final calibration question."
      : `Calibration question ${questionNumber} of ${MAX_QUESTIONS}.`;
  return trimmed.endsWith(".") ? `${trimmed} ${progress}` : `${trimmed}. ${progress}`;
}

function describePreferenceHighlights(state: ProfileState): string[] {
  const scored = state.softPrefs
    .filter((pref) => pref.confidence >= 0.6 && pref.weight >= 0.25)
    .map((pref) => ({
      pref,
      score: pref.confidence * Math.abs(pref.weight)
    }))
    .sort((a, b) => b.score - a.score);

  const phrases: string[] = [];
  const seen = new Set<string>();
  for (const entry of scored) {
    const phrase = describePreference(entry.pref);
    if (!phrase || seen.has(phrase)) continue;
    phrases.push(phrase);
    seen.add(phrase);
    if (phrases.length >= 2) break;
  }
  return phrases;
}

function describePreference(pref: FeatureWeight): string | null {
  switch (pref.feature) {
    case "lifestyle.outdoorsy":
      return "leaning outdoorsy weekends";
    case "lifestyle.culture":
      return "drawn to culture-forward plans";
    case "lifestyle.homebody":
      return "cozy nights-in energy";
    case "lifestyle.nightlife":
      return "up for music/nightlife";
    case "communication.daily_texts":
      return "likes daily touchpoints";
    case "communication.calls":
      return "values quick catch-up calls";
    case "communication.voice_notes":
      return "into voice notes";
    case "communication.weekly_checkins":
      return "prefers weekly check-ins";
    case "relationship.pace":
      return pref.weight >= 0.6 ? "ready for faster momentum" : null;
    case "lifestyle.travel_frequency":
      return pref.weight >= 0.5 ? "loves regular getaways" : null;
    case "lifestyle.fitness_rhythm":
      return pref.weight >= 0.5 ? "keeps a steady fitness rhythm" : null;
    default:
      return null;
  }
}

function readDealbreakerValue(state: ProfileState, key: string): unknown {
  const dealbreakers = state.hardConstraints.dealbreakers;
  if (!dealbreakers || typeof dealbreakers !== "object") return undefined;
  if (key in (dealbreakers as Record<string, unknown>)) {
    return (dealbreakers as Record<string, unknown>)[key];
  }
  const canonical = canonicalKey(key);
  const entry = Object.entries(dealbreakers as Record<string, unknown>).find(
    ([candidate]) => canonicalKey(candidate) === canonical
  );
  return entry ? entry[1] : undefined;
}

function canonicalKey(key: string): string {
  return key.replace(/[\s._-]+/g, "").toLowerCase();
}

function buildSlateMessage(
  state: ProfileState,
  slate: ScoredCandidate[],
  askedCount: number,
  confidence: number,
  reflection: string
): string {
  const constraints: string[] = [];
  if (state.hardConstraints.maxDistanceKm != null) {
    constraints.push(`${state.hardConstraints.maxDistanceKm} km radius`);
  }
  if (state.hardConstraints.dealbreakers?.["lifestyle.smoking"] === "no") {
    constraints.push("non-smokers");
  }
  const prefix = constraints.length ? `Keeping ${constraints.join(" & ")} in play,` : "Based on what you've shared,";
  const countDescriptor = slate.length === 3 ? "three matches" : `${slate.length} options`;
  const calibrationHint =
    confidence >= CONFIDENCE_TARGET
      ? "Ready to surface intros."
      : "We'll keep adapting feedback from here.";
  const questionHint =
    askedCount > 0 ? `Logged ${askedCount} high-signal preferences.` : "Seeded directly from your intake.";
  return `${reflection} ${prefix} here are ${countDescriptor} to react to. ${calibrationHint} ${questionHint}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
