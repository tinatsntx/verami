import { expectedInformationGain } from "./informationGain";
import { questionBank } from "./questionBank";
import { ProfileState, Question } from "./types";

interface RankedQuestion {
  question: Question;
  ig: number;
}

export function selectNextQuestion(
  state: ProfileState,
  candidateScores: number[],
  bank: Question[] = questionBank
): Question | null {
  const eligible = bank.filter((question) => isEligible(question, state));
  if (!eligible.length) return null;

  const ranked: RankedQuestion[] = eligible.map((question) => ({
    question,
    ig: expectedInformationGain(state, question, candidateScores)
  }));

  ranked.sort((a, b) => {
    if (b.ig !== a.ig) return b.ig - a.ig;
    if (a.question.dealbreaker && !b.question.dealbreaker) return -1;
    if (b.question.dealbreaker && !a.question.dealbreaker) return 1;
    const aDuration = a.question.estimatedSeconds ?? 15;
    const bDuration = b.question.estimatedSeconds ?? 15;
    return aDuration - bDuration;
  });

  const top = ranked.find((entry) => entry.ig > 0.005) ?? ranked[0];
  return top.question;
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
