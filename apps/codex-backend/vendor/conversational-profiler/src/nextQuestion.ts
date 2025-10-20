import { MIN_IG_TO_ASK, expectedInformationGain } from "./informationGain";
import { questionBank } from "./questionBank";
import { ProfileState, Question } from "./types";

interface RankedQuestion {
  question: Question;
  ig: number;
}

const KIND_PRIORITY: Record<Question["kind"], number> = {
  single: 0,
  bestworst: 1,
  triad: 2
};

export function selectNextQuestion(
  state: ProfileState,
  candidateScores: number[],
  bank: Question[] = questionBank
): Question | null {
  const questionMap = new Map(bank.map((item) => [item.id, item]));
  const history = new Set(state.askedQuestions.slice(-3));
  const lastKind = findLastKind(state.askedQuestions, questionMap);

  const eligible = bank.filter((question) => isEligible(question, state));
  if (!eligible.length) return null;

  const ranked: RankedQuestion[] = eligible.map((question) => ({
    question,
    ig: expectedInformationGain(state, question, candidateScores)
  }));
  const triadEntries = ranked.filter((entry) => entry.question.kind === "triad");

  const dealbreakers = ranked.filter((entry) => entry.question.dealbreaker);
  if (dealbreakers.length) {
    const triadOverride = triadEntries.filter((entry) => shouldPrioritizeTriad(entry.question, state));
    if (triadOverride.length) {
      return pickBest(triadOverride, history, lastKind);
    }
    return pickBest(dealbreakers, history, lastKind);
  }

  const viable = ranked.filter((entry) => entry.ig >= MIN_IG_TO_ASK);
  if (!viable.length) {
    return null;
  }

  const viableTriads = viable.filter((entry) => entry.question.kind === "triad");
  if (viableTriads.length) {
    return pickBest(viableTriads, history, lastKind);
  }

  return pickBest(viable, history, lastKind);
}

function shouldPrioritizeTriad(question: Question, state: ProfileState): boolean {
  if (question.kind !== "triad") return false;
  const eligibility = state.runtime?.triadEligibility?.[question.id] ?? false;
  if (!eligibility) return false;
  if (state.askedQuestions.includes(question.id)) return false;
  return (state.runtime?.topSignatureStreak ?? 0) >= 1;
}

function isEligible(question: Question, state: ProfileState) {
  if (state.askedQuestions.includes(question.id)) {
    return false;
  }
  if (!question.when(state)) {
    return false;
  }
  return question.depends_on.every((dependency) => state.askedQuestions.includes(dependency));
}

function pickBest(entries: RankedQuestion[], history: Set<string>, lastKind: Question["kind"] | null): Question {
  const sorted = [...entries].sort((a, b) => {
    if (Math.abs(b.ig - a.ig) > 1e-4) return b.ig - a.ig;
    const aHistoryPenalty = history.has(a.question.id) ? 1 : 0;
    const bHistoryPenalty = history.has(b.question.id) ? 1 : 0;
    if (aHistoryPenalty !== bHistoryPenalty) return aHistoryPenalty - bHistoryPenalty;
    if (lastKind) {
      const aSameKind = a.question.kind === lastKind ? 1 : 0;
      const bSameKind = b.question.kind === lastKind ? 1 : 0;
      if (aSameKind !== bSameKind) return aSameKind - bSameKind;
    }
    const aKindPriority = KIND_PRIORITY[a.question.kind];
    const bKindPriority = KIND_PRIORITY[b.question.kind];
    if (aKindPriority !== bKindPriority) return aKindPriority - bKindPriority;
    const aDuration = a.question.estimatedSeconds ?? 15;
    const bDuration = b.question.estimatedSeconds ?? 15;
    if (aDuration !== bDuration) return aDuration - bDuration;
    return a.question.id.localeCompare(b.question.id);
  });
  return sorted[0]?.question ?? entries[0].question;
}

function findLastKind(
  asked: string[],
  questionMap: Map<string, Question>
): Question["kind"] | null {
  for (let index = asked.length - 1; index >= 0; index -= 1) {
    const question = questionMap.get(asked[index]);
    if (question) {
      return question.kind;
    }
  }
  return null;
}
