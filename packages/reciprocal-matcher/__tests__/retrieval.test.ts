import {
  tokenize,
  candidateFullText,
  buildCandidateVector,
  buildUserVector,
  cosineSimilarity,
  CandidateInput,
  UserTraits,
  Vector,
} from "../src/retrieval";

describe("retrieval module", () => {
  describe("tokenize", () => {
    it("should return empty array for empty or nullish text", () => {
      expect(tokenize("")).toEqual([]);
      // @ts-expect-error testing invalid input
      expect(tokenize(null)).toEqual([]);
      // @ts-expect-error testing invalid input
      expect(tokenize(undefined)).toEqual([]);
    });

    it("should lowercase and extract alphanumeric tokens", () => {
      expect(tokenize("Hello World! 123")).toEqual(["hello", "world", "123"]);
      expect(tokenize("foo-bar_baz")).toEqual(["foo", "bar", "baz"]);
    });
  });

  describe("candidateFullText", () => {
    it("should combine profileText and metadata", () => {
      const candidate: CandidateInput = {
        id: "1",
        profileText: "Software Engineer",
        metadata: {
          skills: ["TypeScript", "React"],
          years: 5,
          active: true, // Should be ignored based on implementation
          object: { nested: true } // Should be ignored based on implementation
        },
      };

      const result = candidateFullText(candidate);
      expect(result).toContain("Software Engineer");
      expect(result).toContain("TypeScript");
      expect(result).toContain("React");
      expect(result).toContain("5");
      expect(result).not.toContain("true");
      expect(result).not.toContain("object");
    });

    it("should handle missing metadata or profileText", () => {
      const candidate1: CandidateInput = {
        id: "1",
        profileText: "Just profile",
        metadata: {},
      };
      expect(candidateFullText(candidate1)).toBe("Just profile");

      const candidate2: CandidateInput = {
        id: "2",
        profileText: "",
        metadata: {
          role: "Developer",
        },
      };
      expect(candidateFullText(candidate2)).toBe("Developer");
    });
  });

  describe("buildCandidateVector", () => {
    it("should build vector with normalized term frequencies", () => {
      const candidate: CandidateInput = {
        id: "1",
        profileText: "hello hello world",
        metadata: {},
      };

      const vector = buildCandidateVector(candidate);
      expect(vector.get("hello")).toBeCloseTo(2 / 3);
      expect(vector.get("world")).toBeCloseTo(1 / 3);
    });

    it("should handle empty candidate text", () => {
      const candidate: CandidateInput = {
        id: "1",
        profileText: "",
        metadata: {},
      };

      const vector = buildCandidateVector(candidate);
      expect(vector.size).toBe(0);
    });
  });

  describe("buildUserVector", () => {
    it("should build vector with base and value tokens based on traits", () => {
      const traits: UserTraits = {
        Role: { value: "Engineer", confidence: 0.8 },
      };

      const vector = buildUserVector(traits);

      // baseToken: "role", confidence: 0.8
      expect(vector.get("role")).toBeCloseTo(0.8);
      // valueToken: "role:engineer", confidence * 1.1 = 0.8 * 1.1 = 0.88
      expect(vector.get("role:engineer")).toBeCloseTo(0.88);
    });

    it("should accumulate confidence for same tokens", () => {
      const traits: UserTraits = {
        Skill1: { value: "JS", confidence: 0.5 },
        Skill2: { value: "JS", confidence: 0.5 },
      };

      const vector = buildUserVector(traits);

      // Both keys are different: "skill1" and "skill2"
      expect(vector.get("skill1")).toBeCloseTo(0.5);
      expect(vector.get("skill2")).toBeCloseTo(0.5);

      // Both produce different valueTokens: "skill1:js" and "skill2:js"
      // So valueTokens are "skill1:js" and "skill2:js"
      expect(vector.get("skill1:js")).toBeCloseTo(0.5 * 1.1);
      expect(vector.get("skill2:js")).toBeCloseTo(0.5 * 1.1);
    });

    it("should handle clamping of confidence values", () => {
      const traits: UserTraits = {
        TooHigh: { value: "A", confidence: 1.5 },
        TooLow: { value: "B", confidence: -0.5 },
        NotFinite: { value: "C", confidence: NaN },
      };

      const vector = buildUserVector(traits);

      expect(vector.get("toohigh")).toBe(1);
      expect(vector.get("toolow")).toBe(0);
      expect(vector.get("notfinite")).toBe(0);
    });
  });

  describe("cosineSimilarity", () => {
    it("should return 1 for identical vectors", () => {
      const a: Vector = new Map([["a", 1], ["b", 2]]);
      const b: Vector = new Map([["a", 1], ["b", 2]]);

      expect(cosineSimilarity(a, b)).toBeCloseTo(1);
    });

    it("should return 0 for orthogonal vectors", () => {
      const a: Vector = new Map([["a", 1]]);
      const b: Vector = new Map([["b", 1]]);

      expect(cosineSimilarity(a, b)).toBe(0);
    });

    it("should return 0 if one or both vectors are empty", () => {
      const empty: Vector = new Map();
      const a: Vector = new Map([["a", 1]]);

      expect(cosineSimilarity(empty, a)).toBe(0);
      expect(cosineSimilarity(a, empty)).toBe(0);
      expect(cosineSimilarity(empty, empty)).toBe(0);
    });

    it("should correctly compute similarity for partially overlapping vectors", () => {
      const a: Vector = new Map([["x", 1], ["y", 1]]);
      const b: Vector = new Map([["x", 1], ["z", 1]]);

      // dot = 1*1 = 1
      // normA = sqrt(1^2 + 1^2) = sqrt(2)
      // normB = sqrt(1^2 + 1^2) = sqrt(2)
      // sim = 1 / (sqrt(2) * sqrt(2)) = 0.5
      expect(cosineSimilarity(a, b)).toBeCloseTo(0.5);
    });
  });
});
