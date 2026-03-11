import {
  InMemoryTwoTowerIndex,
  retrieveCandidates,
  userEmbedding
} from "../src/retrieval";
import { Candidate, ProfileState } from "../src/types";

describe("retrieval module", () => {
  describe("InMemoryTwoTowerIndex", () => {
    it("returns empty array when querying an empty index", () => {
      const index = new InMemoryTwoTowerIndex();
      const results = index.query([1, 0, 0], 5);
      expect(results).toEqual([]);
    });

    it("adds profiles and retrieves top k candidates based on cosine similarity", () => {
      const index = new InMemoryTwoTowerIndex();

      const c1: Candidate = { id: "c1", displayName: "A", attributes: {}, embedding: [1, 0, 0] };
      const c2: Candidate = { id: "c2", displayName: "B", attributes: {}, embedding: [0, 1, 0] };
      const c3: Candidate = { id: "c3", displayName: "C", attributes: {}, embedding: [0.707, 0.707, 0] };

      index.addProfile(c1);
      index.addProfile(c2);
      index.addProfile(c3);

      // Query strongly matching c1
      const q1 = index.query([1, 0.1, 0], 2);
      expect(q1.length).toBe(2);
      expect(q1[0].id).toBe("c1");
      expect(q1[1].id).toBe("c3");

      // Query strongly matching c2
      const q2 = index.query([0.1, 1, 0], 1);
      expect(q2.length).toBe(1);
      expect(q2[0].id).toBe("c2");
    });

    it("handles zero vectors gracefully", () => {
      const index = new InMemoryTwoTowerIndex();
      const c1: Candidate = { id: "c1", displayName: "A", attributes: {}, embedding: [0, 0, 0] };
      index.addProfile(c1);

      const q1 = index.query([0, 0, 0], 1);
      expect(q1.length).toBe(1);
      expect(q1[0].id).toBe("c1");
    });
  });

  describe("userEmbedding", () => {
    const baseState = (): ProfileState => ({
      hardConstraints: {},
      softPrefs: [],
      latentVector: [],
      askedQuestions: [],
      evidenceLog: [],
      implicitSignals: {},
      runtime: {}
    });

    it("returns a default fallback vector when state has no data", () => {
      const state = baseState();
      const embedding = userEmbedding(state);

      // Default dim is 12, fallback is [1, 0, ..., 0]
      expect(embedding.length).toBe(12);
      expect(embedding[0]).toBe(1);
      expect(embedding.slice(1).every(v => v === 0)).toBe(true);
    });

    it("normalizes a non-zero latent vector", () => {
      const state = baseState();
      state.latentVector = [3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      const embedding = userEmbedding(state);

      // Magnitude of [3, 4] is 5, so normalized is [0.6, 0.8]
      expect(embedding[0]).toBeCloseTo(0.6);
      expect(embedding[1]).toBeCloseTo(0.8);
    });

    it("incorporates soft preferences into the vector", () => {
      const state = baseState();
      // Without soft prefs
      const embed1 = userEmbedding(state);

      // With soft prefs
      state.softPrefs = [{ feature: "testFeature", weight: 1.0, confidence: 0.8 }];
      const embed2 = userEmbedding(state);

      expect(embed1).not.toEqual(embed2);
    });

    it("incorporates implicit signals into the vector", () => {
      const state = baseState();
      const embed1 = userEmbedding(state);

      state.implicitSignals = { "testSignal": 1.0 };
      const embed2 = userEmbedding(state);

      expect(embed1).not.toEqual(embed2);
    });
  });

  describe("retrieveCandidates", () => {
    it("uses userEmbedding and queries the index", () => {
      const index = new InMemoryTwoTowerIndex();
      const c1: Candidate = { id: "c1", displayName: "A", attributes: {}, embedding: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
      index.addProfile(c1);

      const state: ProfileState = {
        hardConstraints: {},
        softPrefs: [],
        latentVector: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // matches c1 perfectly
        askedQuestions: [],
        evidenceLog: [],
        implicitSignals: {},
        runtime: {}
      };

      const results = retrieveCandidates(state, index, 1);
      expect(results.length).toBe(1);
      expect(results[0].id).toBe("c1");
    });

    it("respects the k parameter", () => {
      const index = new InMemoryTwoTowerIndex();
      const baseEmbed = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      const c1: Candidate = { id: "c1", displayName: "A", attributes: {}, embedding: baseEmbed };
      const c2: Candidate = { id: "c2", displayName: "B", attributes: {}, embedding: baseEmbed };
      const c3: Candidate = { id: "c3", displayName: "C", attributes: {}, embedding: baseEmbed };

      index.addProfile(c1);
      index.addProfile(c2);
      index.addProfile(c3);

      const state: ProfileState = {
        hardConstraints: {},
        softPrefs: [],
        latentVector: baseEmbed,
        askedQuestions: [],
        evidenceLog: [],
        implicitSignals: {},
        runtime: {}
      };

      const results = retrieveCandidates(state, index, 2);
      expect(results.length).toBe(2);
    });
  });
});
