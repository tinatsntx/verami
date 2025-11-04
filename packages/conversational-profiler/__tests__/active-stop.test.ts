import { pickNextQuestion } from '../src/active';

test('does not stop before minQuestionsBeforeStop', () => {
  const state = {
    askedQuestions: [],
    candidatePool: [],
    userTraits: { distance_flex: { value: 25, confidence: 0.2 } },
    targetConfidence: 0.78,
    K: 3
  };
  const out = pickNextQuestion(
    state,
    { eps: 0.99, minQuestionsBeforeStop: 2 },
    { topN: () => [] as any }
  );
  expect(out.stop).toBe(false);
  expect(out.id).toBeTruthy();
});
