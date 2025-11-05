import { pickNextQuestion, Traits } from "../src/active";
import { SENSITIVE_STEALTH } from "../src/questions_sensitive";
import { SCENARIOS } from "../src/stealth_bank";

const stubTopN = () => [] as any;

describe("sensitive consent gating", () => {
  const g: any = globalThis as any;
  g.process = g.process ?? { env: {} };
  const originalEnv = g.process.env.SENSITIVE_PREFS_ENABLED;

  beforeEach(() => {
    g.process.env.SENSITIVE_PREFS_ENABLED = "1";
  });

  afterEach(() => {
    g.process.env.SENSITIVE_PREFS_ENABLED = originalEnv;
  });

  const calibratedTraits: Traits = {
    distance_flex: { value: 25, confidence: 0.92 },
    smoking: { value: "no", confidence: 0.93 },
    relationship_intent: { value: "serious", confidence: 0.9 }
  };
  const scenarioIds = SCENARIOS.map((scenario) => scenario.id);

  it("emits a sensitive stealth question when consented and calibrations settled", () => {
    const state = {
      askedQuestions: ["distance_flex", "smoking", "relationship_intent", ...scenarioIds],
      candidatePool: [],
      userTraits: {
        ...calibratedTraits,
        date_style: { value: null, confidence: 0.2 }
      },
      targetConfidence: 0.95,
      K: 3,
      maxQuestions: 99,
      sensitiveConsent: true
    };
    const out = pickNextQuestion(state, { eps: 0 }, { topN: stubTopN });
    expect(out.stop).toBe(false);
    expect(SENSITIVE_STEALTH.some((question) => question.id === out.id)).toBe(true);
  });

  it("does not ask sensitive stealth questions without consent", () => {
    const state = {
      askedQuestions: ["distance_flex", "smoking", "relationship_intent", ...scenarioIds],
      candidatePool: [],
      userTraits: {
        ...calibratedTraits,
        date_style: { value: null, confidence: 0.2 }
      },
      targetConfidence: 0.95,
      K: 3,
      maxQuestions: 99,
      sensitiveConsent: false
    };
    const out = pickNextQuestion(state, { eps: 0 }, { topN: stubTopN });
    expect(out.stop).toBe(true);
    expect(out.stopReason).toBe("low_information_gain");
  });
});
