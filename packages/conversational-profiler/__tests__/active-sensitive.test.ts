import { pickNextQuestion, Traits } from "../src/active";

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

  it("emits a sensitive stealth question when consented and calibrations settled", () => {
    const state = {
      askedQuestions: ["distance_flex", "smoking", "relationship_intent", "first_meet_style", "weekend_tempo"],
      candidatePool: [],
      userTraits: {
        ...calibratedTraits,
        date_style: { value: null, confidence: 0.2 }
      },
      targetConfidence: 0.95,
      K: 3,
      sensitiveConsent: true
    };
    const out = pickNextQuestion(state, { eps: 0 }, { topN: stubTopN });
    expect(out.stop).toBe(false);
    expect(out.id).toBe("first_meet_logistics");
  });

  it("does not ask sensitive stealth questions without consent", () => {
    const state = {
      askedQuestions: ["distance_flex", "smoking", "relationship_intent", "first_meet_style", "weekend_tempo"],
      candidatePool: [],
      userTraits: {
        ...calibratedTraits,
        date_style: { value: null, confidence: 0.2 }
      },
      targetConfidence: 0.95,
      K: 3,
      sensitiveConsent: false
    };
    const out = pickNextQuestion(state, { eps: 0 }, { topN: stubTopN });
    expect(out.stop).toBe(true);
    expect(out.stopReason).toBe("low_information_gain");
  });
});
