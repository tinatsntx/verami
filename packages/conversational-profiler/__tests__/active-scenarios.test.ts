import { pickNextQuestion, Traits } from "../src/active";
import { SCENARIOS } from "../src/stealth_bank";

const stubTopN = () => [] as any;

describe("scenario steering", () => {
  const g: any = globalThis as any;
  g.process = g.process ?? { env: {} };
  const originalMin = g.process.env.MIN_STEALTH_QUESTIONS;

  beforeEach(() => {
    g.process.env.MIN_STEALTH_QUESTIONS = "2";
  });

  afterEach(() => {
    g.process.env.MIN_STEALTH_QUESTIONS = originalMin;
  });

  it("asks additional scenarios before stopping on confidence", () => {
    const traits: Traits = {
      distance_flex: { value: 10, confidence: 0.92 },
      smoking: { value: "no", confidence: 0.92 },
      relationship_intent: { value: "serious", confidence: 0.9 },
      tempo: { value: null, confidence: 0.2 }
    };
    const state = {
      askedQuestions: ["distance_flex", "smoking", "relationship_intent"],
      candidatePool: [],
      userTraits: traits,
      targetConfidence: undefined,
      K: 3
    };

    const out = pickNextQuestion(state, undefined, { topN: stubTopN });
    expect(out.stop).toBe(false);
    expect(SCENARIOS.some((scenario) => scenario.id === out.id)).toBe(true);
  });
});
