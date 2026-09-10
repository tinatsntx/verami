import {
  computeCompatibilityScore,
  evaluateCompatibilityWithLLM,
  evaluateCompatibilityWithReceipt,
  VeramiIntake,
  CompatibilityResult,
} from "../src/matching";
import { createJsonResponse, getResponseOutputText } from "../src/openaiClient";

jest.mock("../src/openaiClient", () => ({
  createJsonResponse: jest.fn(),
  getResponseOutputText: jest.fn(),
}));

const mockCreateJsonResponse = createJsonResponse as jest.Mock;
const mockGetResponseOutputText = getResponseOutputText as jest.Mock;


describe("matching", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("computeCompatibilityScore", () => {
    const defaultUser = {
      userId: "user-1",
      emotionalAvailability: 3,
      relationshipGoal12Months: [],
      dealbreakers: [],
      partnerValues: [],
      paceOfDating: "moderate",
    };

    it("evaluates a mixed result by default when alignment is minimal", () => {
      const a = { ...defaultUser };
      const b = { ...defaultUser, userId: "user-2" };

      const result = computeCompatibilityScore(a, b);
      // goalsAlignmentScore = 10 (none specified)
      // valuesAlignmentScore = 8
      // paceAlignmentScore = 7
      // readinessAlignmentScore = 15 (diff <= 1)
      // Total = 40 -> poor
      expect(result.label).toBe("mixed");
      expect(result.score).toBe(48);
      expect(result.hardBlockers).toHaveLength(0);
    });

    it("evaluates a great result when highly aligned", () => {
      const a = {
        ...defaultUser,
        relationshipGoal12Months: ["serious long-term"],
        partnerValues: ["honesty", "communication", "humor", "growth"],
        paceOfDating: "fast",
      };
      const b = {
        ...defaultUser,
        userId: "user-2",
        relationshipGoal12Months: ["serious long-term"],
        partnerValues: ["honesty", "communication", "humor", "growth"],
        paceOfDating: "fast",
      };

      const result = computeCompatibilityScore(a, b);
      // goalsAlignmentScore = 25
      // valuesAlignmentScore = 35 (>=4)
      // paceAlignmentScore = 12
      // readinessAlignmentScore = 15
      // Total = 87 -> great
      expect(result.label).toBe("great");
      expect(result.score).toBe(90);
    });

    it("does not overstate confidence from only two shared values", () => {
      const a = { ...defaultUser, relationshipGoal12Months: ["serious"], partnerValues: ["honesty", "kindness"] };
      expect(computeCompatibilityScore(a, { ...a, userId: "user-2" }).label).toBe("good");
    });

    it("blocks when one wants serious and the other wants casual", () => {
      const a = {
        ...defaultUser,
        relationshipGoal12Months: ["serious long-term"],
      };
      const b = {
        ...defaultUser,
        userId: "user-2",
        relationshipGoal12Months: ["casual"],
      };

      const result = computeCompatibilityScore(a, b);
      expect(result.label).toBe("blocked");
      expect(result.hardBlockers.length).toBeGreaterThan(0);
      expect(result.hardBlockers[0]).toContain("serious");
    });

    it("does not invent a hard blocker from different numbers of dealbreakers", () => {
      const a = {
        ...defaultUser,
        dealbreakers: ["smoking", "pets", "kids", "distance"],
      };
      const b = {
        ...defaultUser,
        userId: "user-2",
        dealbreakers: ["smoking"],
      };

      const result = computeCompatibilityScore(a, b);
      expect(result.label).not.toBe("blocked");
      expect(result.hardBlockers).toEqual([]);
    });

    it("correctly penalizes large differences in emotional availability", () => {
      const a = {
        ...defaultUser,
        emotionalAvailability: 1, // High difference
      };
      const b = {
        ...defaultUser,
        userId: "user-2",
        emotionalAvailability: 4,
      };

      const result = computeCompatibilityScore(a, b);
      // diff = 3 -> readinessAlignmentScore = 5 (instead of 15)
      // This should affect the score and risk flags.
      expect(result.riskFlags.length).toBeGreaterThan(0);
      expect(result.riskFlags[0]).toContain("readiness levels");
    });
  });

  describe("evaluateCompatibilityWithLLM", () => {
    const defaultIntake: VeramiIntake = {
      userId: "user-1",
      emotionalAvailability: 3,
      relationshipGoal12Months: [],
      dealbreakers: [],
      partnerValues: [],
      paceOfDating: "moderate",
    };

    const validJSONResponse = {
      score: 85,
      label: "great",
      summary: "A great match based on shared goals.",
      reasonsPositive: ["You both want long-term."],
      reasonsNegative: [],
      hardBlockers: [],
      suggestedConversationTopics: [],
      riskFlags: [],
    };

    it("parses and returns a valid JSON response from the LLM", async () => {
      mockCreateJsonResponse.mockResolvedValueOnce({ id: "mock-response" });
      mockGetResponseOutputText.mockReturnValueOnce(JSON.stringify(validJSONResponse));

      const payload = {
        a: { ...defaultIntake },
        b: { ...defaultIntake, userId: "user-2" },
      };

      const result = await evaluateCompatibilityWithLLM(payload);
      expect(mockCreateJsonResponse).toHaveBeenCalledTimes(1);
      expect(mockGetResponseOutputText).toHaveBeenCalledTimes(1);
      expect(result.score).toBe(85);
      expect(result.label).toBe("great");
    });

    it("falls back to baseline if the LLM returns invalid JSON", async () => {
      mockCreateJsonResponse.mockResolvedValueOnce({ id: "mock-response" });
      mockGetResponseOutputText.mockReturnValueOnce("This is not valid JSON.");

      const baseline: CompatibilityResult = {
        score: 45,
        label: "mixed",
        summary: "Baseline summary.",
        reasonsPositive: [],
        reasonsNegative: [],
        hardBlockers: [],
        suggestedConversationTopics: [],
        riskFlags: [],
      };

      const payload = {
        a: { ...defaultIntake },
        b: { ...defaultIntake, userId: "user-2" },
        baseline,
      };

      const result = await evaluateCompatibilityWithLLM(payload);
      // It should catch the JSON.parse error and return the baseline values
      expect(result.score).toBe(45);
      expect(result.label).toBe("mixed");
      expect(result.summary).toBe("Baseline summary.");
    });

    it("marks empty output as a fallback, never as provider success", async () => {
      mockCreateJsonResponse.mockResolvedValueOnce({ id: "mock-response" });
      mockGetResponseOutputText.mockReturnValueOnce(null);

      const payload = {
        a: { ...defaultIntake },
        b: { ...defaultIntake, userId: "user-2" },
      };

      expect(await evaluateCompatibilityWithReceipt(payload)).toMatchObject({
        source: "fallback", reason: "empty_output"
      });
    });
    it.each([
      "not-json", "{}", '{"score":99}',
      JSON.stringify({ ...validJSONResponse, score: 101 }),
      JSON.stringify({ ...validJSONResponse, label: "excellent" }),
      JSON.stringify({ ...validJSONResponse, reasonsPositive: [123] }),
    ])("does not count malformed or invalid output as success", async (content) => {
      mockCreateJsonResponse.mockResolvedValueOnce({});
      mockGetResponseOutputText.mockReturnValueOnce(content);
      const result = await evaluateCompatibilityWithReceipt({ a: defaultIntake, b: defaultIntake });
      expect(result.source).toBe("fallback");
      expect(result.reason).toBe("invalid_output");
      expect(result.result).toEqual(computeCompatibilityScore(defaultIntake, defaultIntake));
    });
    it("keeps provider failure reasons sanitized and preserves baseline blockers", async () => {
      mockCreateJsonResponse.mockRejectedValueOnce({ status: 400, message: "private profile" });
      const b = { ...defaultIntake, relationshipGoal12Months: ["casual"] };
      const a = { ...defaultIntake, relationshipGoal12Months: ["long-term"] };
      const result = await evaluateCompatibilityWithReceipt({ a, b });
      expect(result).toMatchObject({ source: "fallback", reason: "invalid_request", receipt: null });
      expect(result.result.hardBlockers.length).toBeGreaterThan(0);
      expect(JSON.stringify(result)).not.toContain("private profile");
    });
    it("reports valid model output separately from the baseline", async () => {
      mockCreateJsonResponse.mockResolvedValueOnce({});
      mockGetResponseOutputText.mockReturnValueOnce(JSON.stringify(validJSONResponse));
      expect(await evaluateCompatibilityWithReceipt({ a: defaultIntake, b: defaultIntake })).toMatchObject({
        source: "model", reason: null, result: validJSONResponse
      });
    });
  });
});
