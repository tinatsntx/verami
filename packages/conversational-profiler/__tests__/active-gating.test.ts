import { pickNextQuestion } from '../src/active';

beforeEach(() => {
  const g: any = globalThis as any;
  g.process = g.process ?? { env: {} };
  g.process.env = g.process.env ?? {};
  g.process.env.PROFILER_MAX_QUESTIONS = '6';
});

test('does not ask distance/smoking/intent when intake conf is high', () => {
  const state = {
    askedQuestions: [],
    candidatePool: [],
    userTraits: {
      distance_flex: { value: 15, confidence: 0.95 },
      smoking: { value: 'no', confidence: 0.9 },
      relationship_intent: { value: 'serious', confidence: 0.9 },
    },
    targetConfidence: 0.99,
    K: 3,
    maxQuestions: Number.POSITIVE_INFINITY,
  };
  const out = pickNextQuestion(state, { eps: 0.01 }, { topN: () => [] as any });
  expect(out.stop).toBe(true);
  expect(out.stopReason).toBe('low_information_gain');
});
