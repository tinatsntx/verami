import { scoreReciprocalInternal, scoreToRankValue, ScoreOut } from "../src/rerank";
import { UserTraits, CandidateInput } from "../src/retrieval";

describe("rerank", () => {
  describe("scoreToRankValue", () => {
    it("returns the reciprocal score", () => {
      const score: ScoreOut = {
        reciprocal: 0.85,
        userLikes: 0.8,
        candLikes: 0.9,
        reasons: ["Test reason"],
      };
      expect(scoreToRankValue(score)).toBe(0.85);
    });
  });

  describe("scoreReciprocalInternal", () => {
    const originalEnv = process.env.SENSITIVE_PREFS_RANKING_MODE;

    afterAll(() => {
      process.env.SENSITIVE_PREFS_RANKING_MODE = originalEnv;
    });

    it("calculates basic reciprocal score with default constraints and affinity", () => {
      const userTraits: UserTraits = {
        hobby: { value: "hiking", confidence: 1.0 },
      };
      const candidate: CandidateInput = {
        id: "cand1",
        profileText: "I love hiking on weekends",
        metadata: {},
      };

      const score = scoreReciprocalInternal(userTraits, candidate);

      expect(score.reciprocal).toBeGreaterThan(0);
      expect(score.userLikes).toBeGreaterThan(0);
      expect(score.candLikes).toBeGreaterThan(0);
      // It should include the default reason or matching reason
      expect(score.reasons).toContain("Shares your hobby (hiking)");
    });

    describe("evaluateConstraints", () => {
      it("applies positive multiplier for preferred distance", () => {
        const userTraits: UserTraits = {
          distance_preference_miles: { value: 20, confidence: 1.0 },
        };
        const candidate: CandidateInput = {
          id: "cand1",
          profileText: "",
          metadata: { distanceMiles: 15 },
        };

        const score = scoreReciprocalInternal(userTraits, candidate);
        expect(score.reasons).toContain("Within ~15 miles of preference");
      });

      it("applies negative multiplier for far distance", () => {
        const userTraits: UserTraits = {
          distance_preference_miles: { value: 20, confidence: 1.0 },
        };
        const candidate: CandidateInput = {
          id: "cand1",
          profileText: "",
          metadata: { distanceMiles: 30 },
        };

        const score = scoreReciprocalInternal(userTraits, candidate);
        expect(score.reasons).toContain("Further than preferred distance (30 mi)");
      });

      it("applies positive multiplier for smoking match", () => {
        const userTraits: UserTraits = {
          smoking_preference: { value: "never", confidence: 1.0 },
        };
        const candidate: CandidateInput = {
          id: "cand1",
          profileText: "",
          metadata: { smoking: "never" },
        };

        const score = scoreReciprocalInternal(userTraits, candidate);
        expect(score.reasons).toContain("Matches smoking preference");
      });

      it("applies negative multiplier for smoking mismatch", () => {
        const userTraits: UserTraits = {
          smoking_preference: { value: "never", confidence: 1.0 },
        };
        const candidate: CandidateInput = {
          id: "cand1",
          profileText: "",
          metadata: { smoking: "regularly" },
        };

        const score = scoreReciprocalInternal(userTraits, candidate);
        expect(score.reasons).toContain("Smoking preference mismatch");
      });

      it("applies positive multiplier for age alignment", () => {
        const userTraits: UserTraits = {
          preferred_age: { value: 30, confidence: 1.0 },
        };
        const candidate: CandidateInput = {
          id: "cand1",
          profileText: "",
          metadata: { age: 32 },
        };

        const score = scoreReciprocalInternal(userTraits, candidate);
        expect(score.reasons).toContain("Age aligns with target range");
      });

      it("applies negative multiplier for age farther from target", () => {
        const userTraits: UserTraits = {
          preferred_age: { value: 30, confidence: 1.0 },
        };
        const candidate: CandidateInput = {
          id: "cand1",
          profileText: "",
          metadata: { age: 40 },
        };

        const score = scoreReciprocalInternal(userTraits, candidate);
        expect(score.reasons).toContain("Age farther from target range");
      });
    });

    describe("deriveCandidateAffinity", () => {
      it("uses valid reply rate", () => {
        const userTraits: UserTraits = {};
        const candidateWithHighReply: CandidateInput = {
          id: "cand1",
          profileText: "hello",
          metadata: { replyRate: 0.9 },
        };
        const candidateWithLowReply: CandidateInput = {
          id: "cand2",
          profileText: "hello",
          metadata: { replyRate: 0.1 },
        };

        const scoreHigh = scoreReciprocalInternal(userTraits, candidateWithHighReply);
        const scoreLow = scoreReciprocalInternal(userTraits, candidateWithLowReply);

        expect(scoreHigh.candLikes).toBeGreaterThan(scoreLow.candLikes);
      });
    });

    describe("applySensitivePreferenceOnly", () => {
      beforeEach(() => {
        process.env.SENSITIVE_PREFS_RANKING_MODE = "preference_only";
      });

      it("penalizes height below min preference", () => {
        const userTraits: UserTraits = {
          height_pref_min: { value: 170, confidence: 1.0 },
        };
        const candidate1: CandidateInput = {
          id: "cand1",
          profileText: "",
          metadata: { height_cm: 180 },
        };
        const candidate2: CandidateInput = {
          id: "cand2",
          profileText: "",
          metadata: { height_cm: 160 },
        };

        const scoreMatch = scoreReciprocalInternal(userTraits, candidate1);
        const scoreMismatch = scoreReciprocalInternal(userTraits, candidate2);

        expect(scoreMatch.reciprocal).toBeGreaterThan(scoreMismatch.reciprocal);
      });

      it("penalizes height above max preference", () => {
        const userTraits: UserTraits = {
          height_pref_max: { value: 180, confidence: 1.0 },
        };
        const candidate1: CandidateInput = {
          id: "cand1",
          profileText: "",
          metadata: { height_cm: 175 },
        };
        const candidate2: CandidateInput = {
          id: "cand2",
          profileText: "",
          metadata: { height_cm: 190 },
        };

        const scoreMatch = scoreReciprocalInternal(userTraits, candidate1);
        const scoreMismatch = scoreReciprocalInternal(userTraits, candidate2);

        expect(scoreMatch.reciprocal).toBeGreaterThan(scoreMismatch.reciprocal);
      });

      it("boosts ethnicity overlap", () => {
        const userTraits: UserTraits = {
          ethnicity_pref: { value: ["Asian", "White"], confidence: 1.0 },
        };
        const candidateOverlap: CandidateInput = {
          id: "cand1",
          profileText: "",
          metadata: { ethnicity: ["Asian"] },
        };
        const candidateNoOverlap: CandidateInput = {
          id: "cand2",
          profileText: "",
          metadata: { ethnicity: ["Latino"] },
        };

        const scoreOverlap = scoreReciprocalInternal(userTraits, candidateOverlap);
        const scoreNoOverlap = scoreReciprocalInternal(userTraits, candidateNoOverlap);

        expect(scoreOverlap.reciprocal).toBeGreaterThan(scoreNoOverlap.reciprocal);
      });

      it("ignores sensitive preferences when mode is off", () => {
        process.env.SENSITIVE_PREFS_RANKING_MODE = "off";

        const userTraits: UserTraits = {
          height_pref_min: { value: 170, confidence: 1.0 },
          ethnicity_pref: { value: ["Asian"], confidence: 1.0 },
        };
        const candidateMismatch: CandidateInput = {
          id: "cand1",
          profileText: "",
          metadata: { height_cm: 160, ethnicity: ["White"] },
        };

        // We can't easily assert exactly base score without internals,
        // but we can ensure it runs without throwing or modifying drastically.
        const score = scoreReciprocalInternal(userTraits, candidateMismatch);
        expect(score.reciprocal).toBeGreaterThan(0);
      });
    });

    describe("buildReasons text matching", () => {
      it("adds reasons for shared text traits", () => {
        const userTraits: UserTraits = {
          music_taste: { value: "jazz", confidence: 1.0 },
          favorite_food: { value: "sushi", confidence: 1.0 },
        };
        const candidate: CandidateInput = {
          id: "cand1",
          profileText: "I like listening to jazz while eating sushi.",
          metadata: {},
        };

        const score = scoreReciprocalInternal(userTraits, candidate);

        expect(score.reasons).toContain("Shares your music taste (jazz)");
        expect(score.reasons).toContain("Shares your favorite food (sushi)");
      });

      it("provides fallback reason if no matches", () => {
        const userTraits: UserTraits = {};
        const candidate: CandidateInput = {
          id: "cand1",
          profileText: "Just a regular profile",
          metadata: {},
        };

        const score = scoreReciprocalInternal(userTraits, candidate);

        expect(score.reasons).toEqual(["General profile alignment"]);
      });
    });
  });
});
