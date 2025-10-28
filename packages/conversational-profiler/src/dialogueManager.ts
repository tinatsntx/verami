/**
 * Environment Variables:
 * - CONCIERGE_STATE_SECRET: Backend secret for persisted profiler state handoff.
 * - CONCIERGE_DEBUG: Set to "1" to enable downstream debug logging for turns.
 * - PROFILER_ENABLED: Set to "false" to disable consumers from invoking the profiler flow.
 */
import { MIN_IG_TO_ASK, expectedInformationGain } from "./informationGain";
import { questionBank } from "./questionBank";
import { selectNextQuestion } from "./nextQuestion";
import { exposureBalancer, epsilonGreedyInject } from "./fairness";
import { mmrDiversify, reciprocalScore } from "./reciprocalRank";
import { retrieveCandidates } from "./retrieval";
import { hasConfident } from "./profileState";
import {
  Candidate,
  FeatureWeight,
  ProfilerRuntime,
  ProfileState,
  ProposedTurn,
  Question,
  QuestionCard,
  ScoredCandidate,
  SlateEntry
} from "./types";

export const SLATE_SIZE = 3;
export const MAX_QUESTIONS = 6;
export const CONFIDENCE_TARGET = 0.72;
const MIN_QUESTIONS_FOR_SUBMIT = 4;
const TRIAD_POOL_LIMIT = 20;
const STABILITY_STREAK_THRESHOLD = 2;
const MMR_POOL_FACTOR = 4;
const MMR_LAMBDA = 0.3;
const TRIAD_CHOICES = ["A", "B", "C"] as const;
const KM_TO_MILES = 0.621371;
const runtimeProcess = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
const GENERATIVE_FOLLOWUPS_ENABLED = runtimeProcess?.env?.GENERATIVE_FOLLOWUPS_ENABLED === "1";
const GENERATIVE_SECONDS = 12;

type GenerativeTemplate = {
  id: string;
  text: string;
  feature: string;
  choices: Array<{ label: string; value: string }>;
  needs: string[];
};

const GENERATIVE_TEMPLATES: GenerativeTemplate[] = [
  {
    id: "generative_weekend_energy",
    text: "Key signal: which weekend energy feels most like you right now?",
    feature: "insights.weekend_energy",
    choices: [
      { label: "Reset outdoors", value: "outdoors" },
      { label: "Art & culture dates", value: "culture" },
      { label: "Cozy dinner party", value: "cozy" },
      { label: "Live music night", value: "music" }
    ],
    needs: ["lifestyle.outdoorsy", "lifestyle.culture", "lifestyle.nightlife", "lifestyle.homebody"]
  },
  {
    id: "generative_connection_cadence",
    text: "Key signal: when a match feels promising, how do you like to stay in touch?",
    feature: "insights.connection_cadence",
    choices: [
      { label: "Daily touchpoints", value: "daily" },
      { label: "Every few days", value: "every_few_days" },
      { label: "Weekly deep catch-up", value: "weekly" }
    ],
    needs: ["communication.daily_texts", "communication.calls", "communication.voice_notes", "communication.weekly_checkins"]
  },
  {
    id: "generative_match_intent",
    text: "Key signal: which match story are you most drawn to building right now?",
    feature: "insights.match_story",
    choices: [
      { label: "Partner to plan a future with", value: "future" },
      { label: "Co-pilot who keeps life adventurous", value: "adventure" },
      { label: "Someone grounded who balances my pace", value: "balance" }
    ],
    needs: ["intent.level", "relationship.pace"]
  }
];

type StopReason =
  | "no_candidates"
  | "confidence_target_met"
  | "confidence_target_met_low_slate"
  | "question_limit_reached"
  | "question_bank_exhausted"
  | "low_information_gain"
  | "stable_top_k";

export function formatDistance(distanceKm: number | null | undefined): string {
  if (distanceKm == null || Number.isNaN(distanceKm)) {
    return "0 mi (0 km)";
  }
  if (!Number.isFinite(distanceKm)) {
    return "0 mi (0 km)";
  }
  const roundedKm = distanceKm <= 0 ? 0 : Math.max(1, Math.round(distanceKm));
  const miles = distanceKm <= 0 ? 0 : Math.max(1, Math.round(distanceKm * KM_TO_MILES));
  return `${miles} mi (${roundedKm} km)`;
}

export interface DialogueOptions {
  candidateSampleSize?: number;
  explorationRate?: number;
}

export function proposeNextTurn(
  state: ProfileState,
  index: { addProfile(candidate: Candidate): void; query(userEmbedding: number[], k: number): Candidate[] },
  options: DialogueOptions = {}
): ProposedTurn {
  const runtime = ensureRuntime(state);
  runtime.lastSlateReason = undefined;

  const sampleSize = options.candidateSampleSize ?? 80;
  const explorationRate = options.explorationRate ?? 0.08;
  const retrieved = retrieveCandidates(state, index, sampleSize);
  const scored = scoreCandidates(state, retrieved);
  const candidateScores = scored.map((entry) => entry.score);
  const topCandidateScore = candidateScores[0] ?? 0;
  const confidence = estimateConfidence(state, candidateScores);
  const askedCount = state.askedQuestions.length;
  const reflection = buildReflection(state, confidence);
  const nextQuestionNumber = askedCount + 1;

  runtime.triadPool = buildTriadPool(scored, TRIAD_POOL_LIMIT);
  const stableTop = updateTopSignature(runtime, scored);
  runtime.triadEligibility = computeTriadEligibility(state, candidateScores, runtime.triadPool);
  const triadReady = hasEligibleTriad(state);
  const stableEnough =
    stableTop && (runtime.topSignatureStreak ?? 0) >= STABILITY_STREAK_THRESHOLD && !triadReady;

  const nextQuestion = selectNextQuestion(state, candidateScores, questionBank);
  let questionIg = 0;
  let isDealbreaker = false;
  if (nextQuestion && candidateScores.length) {
    questionIg = expectedInformationGain(state, nextQuestion, candidateScores);
    isDealbreaker = nextQuestion.dealbreaker ?? false;
  }

  const decoratedQuestion = prepareTriadQuestion(nextQuestion, runtime.triadPool);
  const isTriad = decoratedQuestion?.kind === "triad";
  const meetsConfidenceTarget =
    Boolean(decoratedQuestion) &&
    !isDealbreaker &&
    confidence >= CONFIDENCE_TARGET &&
    topCandidateScore >= 0.6;
  const triadEligible =
    Boolean(decoratedQuestion) &&
    isTriad &&
    !meetsConfidenceTarget &&
    (triadReady || questionIg >= MIN_IG_TO_ASK);
  const reachedQuestionLimit = askedCount >= MAX_QUESTIONS;
  const exhaustedQuestionBank = !decoratedQuestion;
  const reachedConfidence = confidence >= CONFIDENCE_TARGET;
  const poorSlate = topCandidateScore < 0.6;
  const shouldAskQuestion =
    Boolean(decoratedQuestion) &&
    askedCount < MAX_QUESTIONS &&
    !stableEnough &&
    (isDealbreaker || (!meetsConfidenceTarget && questionIg >= MIN_IG_TO_ASK) || triadEligible);

  const topReciprocal = Number(topCandidateScore.toFixed(3));
  const baseStats: Record<string, unknown> = {
    askedQuestions: askedCount,
    topReciprocal,
    triadEligible,
    triadReady,
    triadPoolSize: runtime.triadPool?.length ?? 0
  };

  if (!shouldAskQuestion && !reachedConfidence && !reachedQuestionLimit && !decoratedQuestion) {
    const generativeQuestion = maybeProposeGenerativeFollowUp(state, runtime);
    if (generativeQuestion) {
      return {
        message: appendQuestionProgress(reflection, nextQuestionNumber),
        question: generativeQuestion,
        meta: {
          confidence,
          stopReason: "generative_followup",
          generative: true,
          stats: {
            ...baseStats,
            pendingQuestionId: generativeQuestion.id,
            pendingQuestionKind: generativeQuestion.kind
          }
        }
      };
    }
  }

  if (shouldAskQuestion && decoratedQuestion) {
    return {
      message: appendQuestionProgress(reflection, nextQuestionNumber),
      question: decoratedQuestion,
      meta: {
        confidence,
        stats: {
          ...baseStats,
          pendingQuestionId: decoratedQuestion.id,
          pendingQuestionKind: decoratedQuestion.kind
        }
      }
    };
  }

  let stopReason: StopReason | undefined;
  if (scored.length < SLATE_SIZE) {
    stopReason = "no_candidates";
  } else if (reachedConfidence && poorSlate) {
    stopReason = "confidence_target_met_low_slate";
  } else if (reachedConfidence) {
    stopReason = "confidence_target_met";
  } else if (reachedQuestionLimit) {
    stopReason = "question_limit_reached";
  } else if (exhaustedQuestionBank) {
    stopReason = "question_bank_exhausted";
  } else if (stableEnough) {
    stopReason = "stable_top_k";
  } else if (questionIg < MIN_IG_TO_ASK) {
    stopReason = "low_information_gain";
  }

  if (stopReason) {
    runtime.lastSlateReason = stopReason;
  }

  const diversified = mmrDiversify(scored, MMR_LAMBDA, SLATE_SIZE * MMR_POOL_FACTOR);
  const balanced = exposureBalancer(diversified, inferGroup, { primary: 1, secondary: 1 });
  const injected = epsilonGreedyInject(balanced, explorationRate);
  const slateCandidates = injected.slice(0, SLATE_SIZE);
  const slateForMessage = stopReason === "no_candidates" ? scored : slateCandidates;
  const message = buildSlateMessage(
    state,
    slateForMessage,
    askedCount,
    confidence,
    reflection,
    stopReason,
    topCandidateScore
  );

  const finalStopReason = normaliseStopReason(stopReason);
  const meta: Record<string, unknown> = { confidence };
  if (finalStopReason) {
    meta.stopReason = finalStopReason;
  }
  meta.stats = {
    ...baseStats,
    stopReason: finalStopReason ?? null,
    slateCount: slateCandidates.length
  };
  const strictTerminalReasons = new Set<StopReason>([
    "confidence_target_met",
    "confidence_target_met_low_slate",
    "low_information_gain",
    "question_limit_reached"
  ]);
  const softTerminalReasons = new Set<StopReason>(["no_candidates"]);
  const isStrictTerminal = finalStopReason ? strictTerminalReasons.has(finalStopReason) : false;
  const isSoftTerminal = stopReason ? softTerminalReasons.has(stopReason) : false;
  if (isStrictTerminal || confidence >= CONFIDENCE_TARGET || isSoftTerminal) {
    meta.flowClosed = true;
    if (isStrictTerminal && askedCount >= MIN_QUESTIONS_FOR_SUBMIT) {
      meta.nextAction = "submit";
    }
  }

  if (stopReason === "no_candidates") {
    return {
      message,
      slate: scored.map((entry) => toSlateEntry(entry)),
      meta
    };
  }

  return {
    message,
    slate: slateCandidates.map((entry) => toSlateEntry(entry)),
    meta
  };
}

function ensureRuntime(state: ProfileState): ProfilerRuntime {
  if (!state.runtime) {
    (state as ProfileState).runtime = {};
  }
  return state.runtime;
}

function normaliseStopReason(reason: StopReason | undefined): StopReason | undefined {
  if (!reason) {
    return undefined;
  }
  if (reason === "question_bank_exhausted") {
    return "question_limit_reached";
  }
  if (reason === "stable_top_k") {
    return "low_information_gain";
  }
  return reason;
}

function registerAdHocQuestion(runtime: ProfilerRuntime, question: Question) {
  if (!runtime.adHocQuestions) {
    runtime.adHocQuestions = {};
  }
  runtime.adHocQuestions[question.id] = question;
}

function buildTriadPool(scored: ScoredCandidate[], limit: number): QuestionCard[] {
  const pool: QuestionCard[] = [];
  const seen = new Set<string>();
  for (const entry of scored) {
    if (seen.has(entry.candidate.id)) continue;
    seen.add(entry.candidate.id);
    pool.push(toQuestionCard(entry));
    if (pool.length >= limit) break;
  }
  return pool;
}

function computeTriadEligibility(
  state: ProfileState,
  candidateScores: number[],
  triadPool: QuestionCard[] | undefined
): Record<string, boolean> {
  const eligibility: Record<string, boolean> = {};
  const available = triadPool?.length ?? 0;
  const stabilityBonus = (state.runtime?.topSignatureStreak ?? 0) >= 1;
  const triadQuestions = questionBank.filter((question) => question.kind === "triad");
  for (const question of triadQuestions) {
    const required = resolveTriadCardRequirement(question.id);
    const hasCards = available >= required;
    const ig = candidateScores.length ? expectedInformationGain(state, question, candidateScores) : 0;
    const notAsked = !state.askedQuestions.includes(question.id);
    eligibility[question.id] = hasCards && notAsked && (ig >= MIN_IG_TO_ASK || stabilityBonus);
  }
  return eligibility;
}

function hasEligibleTriad(state: ProfileState): boolean {
  const eligibility = state.runtime?.triadEligibility;
  if (!eligibility) return false;
  return Object.entries(eligibility).some(([id, ok]) => ok && !state.askedQuestions.includes(id));
}

function resolveTriadCardRequirement(questionId: string): number {
  const match = /round_(\d+)/i.exec(questionId);
  const round = match ? Math.max(parseInt(match[1], 10), 1) : 1;
  return round * SLATE_SIZE;
}

function updateTopSignature(runtime: ProfilerRuntime, scored: ScoredCandidate[]): boolean {
  if (!scored.length) {
    runtime.topSignature = undefined;
    runtime.topSignatureStreak = 0;
    return false;
  }
  const signature = scored.slice(0, SLATE_SIZE).map((entry) => entry.candidate.id).join("|");
  if (signature === runtime.topSignature) {
    runtime.topSignatureStreak = (runtime.topSignatureStreak ?? 0) + 1;
    return true;
  }
  runtime.topSignature = signature;
  runtime.topSignatureStreak = 1;
  return false;
}

function prepareTriadQuestion(
  question: Question | null | undefined,
  triadPool: QuestionCard[] | undefined
): Question | null {
  if (!question) return null;
  if (question.kind !== "triad") return question;
  if (!triadPool?.length) return null;
  const cards = selectTriadCards(question.id, triadPool);
  if (cards.length < SLATE_SIZE) return null;
  return withTriadCards(question, cards);
}

function maybeProposeGenerativeFollowUp(state: ProfileState, runtime: ProfilerRuntime): Question | null {
  if (!GENERATIVE_FOLLOWUPS_ENABLED) return null;
  for (const template of GENERATIVE_TEMPLATES) {
    if (state.askedQuestions.includes(template.id)) continue;
    if (runtime.adHocQuestions && runtime.adHocQuestions[template.id]) continue;
    const needsSignal = template.needs.some((feature) => !hasConfident(state, feature, 0.6));
    if (!needsSignal) continue;
    const valueMap: Record<string, unknown> = {};
    template.choices.forEach((choice) => {
      valueMap[choice.label] = choice.value;
    });
    const question: Question = {
      id: template.id,
      kind: "single",
      text: template.text,
      choices: template.choices.map((choice) => choice.label),
      reveals: [
        {
          feature: template.feature,
          weight: 0.6,
          valueMap,
          confidenceBoost: 0.7
        }
      ],
      depends_on: [],
      when: () => true,
      estimatedSeconds: GENERATIVE_SECONDS,
      optional: false
    };
    registerAdHocQuestion(runtime, question);
    return question;
  }
  return null;
}

function selectTriadCards(questionId: string, pool: QuestionCard[]): QuestionCard[] {
  const round = Math.max(resolveTriadCardRequirement(questionId) / SLATE_SIZE, 1);
  const start = (round - 1) * SLATE_SIZE;
  const slice = pool.slice(start, start + SLATE_SIZE);
  if (slice.length === SLATE_SIZE) {
    return slice;
  }
  return pool.slice(0, SLATE_SIZE);
}

function withTriadCards(question: Question, cards: QuestionCard[]): Question {
  const choiceMap: Record<string, string> = {};
  TRIAD_CHOICES.forEach((choice, index) => {
    const card = cards[index];
    if (card) {
      choiceMap[choice] = card.id;
    }
  });
  const reveals = question.reveals.map((reveal) => ({
    ...reveal,
    valueMap: { ...(reveal.valueMap ?? {}), ...choiceMap }
  }));
  return {
    ...question,
    cards,
    reveals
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
  const slate: SlateEntry = {
    id: entry.candidate.id,
    displayName: entry.candidate.displayName,
    summary: buildCandidateSummary(entry.candidate),
    age: entry.candidate.age,
    photoUrl: entry.candidate.photoUrl,
    extras: collectExtras(entry.candidate)
  };

  if (Number.isFinite(entry.score)) {
    slate.score = Number(entry.score.toFixed(3));
  }

  return slate;
}

function toQuestionCard(entry: ScoredCandidate): QuestionCard {
  return {
    id: entry.candidate.id,
    displayName: entry.candidate.displayName,
    summary: buildCandidateSummary(entry.candidate),
    age: entry.candidate.age,
    distanceKm: entry.candidate.distanceKm,
    photoUrl: entry.candidate.photoUrl,
    score: Number.isFinite(entry.score) ? Number(entry.score.toFixed(3)) : undefined,
    extras: collectExtras(entry.candidate)
  };
}

function collectExtras(candidate: Candidate): Record<string, unknown> | undefined {
  const extras: Record<string, unknown> = {};
  if (typeof candidate.distanceKm === "number") {
    extras.distanceKm = candidate.distanceKm;
    const miles = Math.round(candidate.distanceKm * KM_TO_MILES);
    if (Number.isFinite(miles) && miles > 0) {
      extras.distanceMiles = miles;
    }
  }
  if (candidate.lifestyle?.smoking) {
    extras.smoking = candidate.lifestyle.smoking;
  }
  return Object.keys(extras).length ? extras : undefined;
}

function buildCandidateSummary(candidate: Candidate): string | undefined {
  const descriptor = sanitiseSummary(candidate.summary);
  if (descriptor) {
    return descriptor;
  }
  const fallbackParts: string[] = [];
  if (typeof candidate.age === "number") {
    fallbackParts.push(String(candidate.age));
  }
  if (typeof candidate.distanceKm === "number") {
    fallbackParts.push(formatDistance(candidate.distanceKm));
  }
  return fallbackParts.length ? fallbackParts.join(" \u00B7 ") : undefined;
}

function sanitiseSummary(summary: string | undefined): string | undefined {
  if (!summary) {
    return undefined;
  }
  let cleaned = summary
    .replace(/\d+\s*(?:km|kilometers?|mi|miles?)\s*away/gi, "")
    .replace(/\s*\bkm\b/gi, "")
    .replace(/\s*\bmi\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  cleaned = cleaned.replace(/^[Â·â€¢,\s-]+/, "").replace(/[Â·â€¢,\s-]+$/, "").trim();
  if (!cleaned.length) {
    return undefined;
  }
  const withoutLeadingAge = cleaned.replace(/^\d+\s*[Â·â€¢-]?\s*/, "").trim();
  if (withoutLeadingAge.length) {
    cleaned = withoutLeadingAge;
  }
  return cleaned.length ? cleaned : undefined;
}

function estimateConfidence(state: ProfileState, scores: number[]): number {
  if (!scores.length) return 0.1;
  const sorted = [...scores].sort((a, b) => b - a);
  const top = sorted[0] ?? 0;
  const third = sorted[2] ?? top * 0.75;
  const spread = Math.max(0, top - third);
  const prefConfidence =
    state.softPrefs.length === 0
      ? 0.25
      : state.softPrefs.reduce((sum, item) => sum + item.confidence, 0) / (state.softPrefs.length * 1.1);
  const coverageBonus = Math.min(state.askedQuestions.length * 0.03, 0.12);
  const topScoreBonus = Math.min(top * 0.25, 0.25);
  return clamp(0.25 + spread * 1.3 + prefConfidence + coverageBonus + topScoreBonus, 0, 1);
}

function buildReflection(state: ProfileState, confidence: number): string {
  const fragments: string[] = [];
  if (typeof state.hardConstraints.maxDistanceKm === "number") {
    const distance = formatDistance(state.hardConstraints.maxDistanceKm);
    fragments.push(`keeping intros within ~${distance}`);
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
  reflection: string,
  stopReason?: StopReason,
  topSlateScore = 0
): string {
  const constraints: string[] = [];
  if (state.hardConstraints.maxDistanceKm != null) {
    constraints.push(`${formatDistance(state.hardConstraints.maxDistanceKm)} radius`);
  }
  if (state.hardConstraints.dealbreakers?.["lifestyle.smoking"] === "no") {
    constraints.push("non-smokers");
  }
  const prefix = constraints.length ? `Keeping ${constraints.join(" & ")} in play,` : "Based on what you've shared,";
  const baseSlateLine = slate.length
    ? `${prefix} here are ${slate.length === 3 ? "three matches" : `${slate.length} options`} to react to.`
    : `${prefix} there aren't any candidates ready yet.`;
  const calibrationHint =
    confidence >= CONFIDENCE_TARGET
      ? "We're confident enough to move forward."
      : "We'll keep adapting feedback from here.";
  const questionHint =
    askedCount > 0 ? `Logged ${askedCount} high-signal preferences.` : "Seeded directly from your intake.";
  const topScorePercent = Math.round(Math.max(0, Math.min(1, topSlateScore)) * 100);

  let closing: string;
  switch (stopReason) {
    case "confidence_target_met":
      closing = `${calibrationHint} Head to Review & Consent when you're ready to submit.`;
      break;
    case "confidence_target_met_low_slate":
      closing = `${calibrationHint} The best intro is landing around ${topScorePercent}% reciprocity; pick the closest vibe or adjust filters to unlock stronger matches before you submit.`;
      break;
    case "question_limit_reached":
      closing = "That's the full calibration set. Review the slate and finish your intake whenever you're ready.";
      break;
    case "question_bank_exhausted":
      closing = "We've asked every high-signal question for now. Review your matches or tweak preferences to explore new paths.";
      break;
    case "low_information_gain":
      closing = "Further questions won't shift the slate much. Consider choosing the closest match or adjusting deal-breakers.";
      break;
    case "stable_top_k":
      closing = "Your top matches haven't changed with the recent answers. Pick the one that fits best or fine-tune your preferences.";
      break;
    case "no_candidates":
      closing = "We couldn't surface enough matches right now. Try widening distance or relaxing deal-breakers, then submit when you're ready.";
      break;
    default:
      closing = `${calibrationHint} ${questionHint}`;
      break;
  }

  return `${reflection} ${baseSlateLine} ${closing}`.trim();
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

