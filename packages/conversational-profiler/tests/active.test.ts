// packages/conversational-profiler/__tests__/active.test.ts
import { pickNextQuestion, QUESTION_BANK, TopN, Traits } from '../src/active';

const pool = [
  { id: 'c1', profileText: 'hiking',  metadata: { distanceMiles: 5,   smoking: 'no'  } },
  { id: 'c2', profileText: 'coffee',  metadata: { distanceMiles: 12,  smoking: 'yes' } },
  { id: 'c3', profileText: 'books',   metadata: { distanceMiles: 50,  smoking: 'no'  } },
  { id: 'c4', profileText: 'music',   metadata: { distanceMiles: 75,  smoking: 'no'  } },
  { id: 'c5', profileText: 'running', metadata: { distanceMiles: 120, smoking: 'yes' } },
];

// Deterministic stub for TopN (same scoring as defaultTopN, but injected to prove DI path)
const stubTopN: TopN = (userTraits: Traits, candidates: any[], K: number) => {
  const distFlex = Number(userTraits?.distance_flex?.value ?? 25);
  const smokingPref = userTraits?.smoking?.value ?? 'any';

  const scored = candidates.map((c: any) => {
    const d = Number(c?.metadata?.distanceMiles ?? 999);
    const base = 0.4;
    const distBoost = d <= distFlex ? 0.4 : Math.max(0, 0.4 - 0.004 * (d - distFlex));
    let smokeBoost = 0;
    if (smokingPref === 'no') smokeBoost = (c?.metadata?.smoking === 'no') ? 0.25 : -0.15;
    else if (smokingPref === 'sometimes') smokeBoost = (c?.metadata?.smoking !== 'yes') ? 0.1 : -0.05;
    const rec = Math.max(0, Math.min(1, base + distBoost + smokeBoost));
    return { id: c.id, score: { reciprocal: rec } };
  }).sort((a: any, b: any) => b.score.reciprocal - a.score.reciprocal);

  return scored.slice(0, K);
};

describe('Active Question EIG', () => {
  test('picks distance_flex and yields positive expected lift + entropy reduction', () => {
    const state = {
      askedQuestions: [],
      candidatePool: pool,
      userTraits: {
        distance_flex: { value: 10, confidence: 0.5 },
        smoking:       { value: 'no', confidence: 0.4 },
        relationship_intent: { value: 'serious', confidence: 0.5 },
      },
      targetConfidence: 0.78,
      K: 3,
    };

    const out = pickNextQuestion(state, { eps: 0.01 }, { topN: stubTopN });
    expect(out.stop).toBe(false);
    expect(out.id).toBe('distance_flex');
    expect(out.expectedLift).toBeGreaterThan(0);
    expect((out.expectedEntropyReduction ?? 0)).toBeGreaterThanOrEqual(0);
  });

  test('stops when confidence target met', () => {
    const state = {
      askedQuestions: ['distance_flex', 'smoking'],
      candidatePool: pool,
      userTraits: {
        distance_flex: { value: 25, confidence: 0.9 },
        smoking:       { value: 'no', confidence: 0.85 },
      },
      targetConfidence: 0.78,
      K: 3,
    };
    const out = pickNextQuestion(state, undefined, { topN: stubTopN });
    expect(out.stop).toBe(true);
    expect(out.stopReason).toBe('confidence_target_met');
  });

  test('stops for low information gain when eps is high', () => {
    const state = {
      askedQuestions: ['distance_flex', 'smoking'],
      candidatePool: pool,
      userTraits: {
        distance_flex: { value: 25, confidence: 0.6 },
        smoking:       { value: 'no',  confidence: 0.6 },
      },
      targetConfidence: 0.95, // keep high to avoid confidence stop
      K: 3,
    };
    const out = pickNextQuestion(state, { eps: 0.5 }, { topN: stubTopN }); // force stop
    expect(out.stop).toBe(true);
    expect(out.stopReason).toBe('low_information_gain');
  });

  test('stops when question limit reached', () => {
    const allIds = QUESTION_BANK.map(q => q.id);
    const askedSubset = allIds.slice(0, allIds.length - 1);
    const state = {
      askedQuestions: askedSubset,
      candidatePool: pool,
      userTraits: {
        distance_flex: { value: 25, confidence: 0.5 },
      },
      targetConfidence: 0.9,
      K: 3,
      maxQuestions: askedSubset.length,
    };
    const out = pickNextQuestion(state, undefined, { topN: stubTopN });
    expect(out.stop).toBe(true);
    expect(out.stopReason).toBe('question_limit_reached');
  });
});
