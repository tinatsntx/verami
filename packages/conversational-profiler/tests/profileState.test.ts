import {
  initFromForm
} from "../src/profileState";

describe("profileState", () => {
  describe("initFromForm", () => {
    it("should initialize a default ProfileState from an empty form", () => {
      const state = initFromForm({});
      expect(state.hardConstraints).toEqual({});
      expect(state.softPrefs).toEqual([]);
      expect(state.askedQuestions).toEqual([]);
      expect(state.evidenceLog).toEqual([]);
      expect(state.latentVector.length).toBe(12);
      expect(state.latentVector.every((v) => v === 0)).toBe(true);
    });

    it("should initialize hard constraints and evidence from form values", () => {
      const form = {
        seeking: ["women", "non-binary"],
        orientation: ["straight"],
        ageRange: [25, 35],
        maxDistanceKm: 50,
        dealbreakers: {
          lifestyle: {
            smoking: "no"
          }
        },
        relationshipIntent: "serious"
      };

      const state = initFromForm(form);

      expect(state.hardConstraints.seeking).toEqual(["women", "non-binary", "straight"]);
      expect(state.hardConstraints.orientation).toEqual(["straight"]);
      expect(state.hardConstraints.ageRange).toEqual([25, 35]);
      expect(state.hardConstraints.maxDistanceKm).toEqual(50);
      expect(state.hardConstraints.dealbreakers).toEqual({
        "lifestyle.smoking": "no"
      });
      expect(state.hardConstraints.intent).toEqual("serious");

      expect(state.evidenceLog.length).toBeGreaterThan(0);
      const evidenceSlots = state.evidenceLog.map((e) => e.slot);
      expect(evidenceSlots).toContain("hardConstraints.seeking");
      expect(evidenceSlots).toContain("hardConstraints.orientation");
      expect(evidenceSlots).toContain("hardConstraints.ageRange");
      expect(evidenceSlots).toContain("hardConstraints.maxDistanceKm");
      expect(evidenceSlots).toContain("hardConstraints.dealbreakers.lifestyle.smoking");
      expect(evidenceSlots).toContain("intent.level");
    });

    it("should extract soft preferences from lifestyle and preferences", () => {
      const form = {
        lifestyle: {
          pets: true,
          diet: "vegan"
        },
        preferences: {
          lifestyle: {
            fitness: "high"
          },
          interests: ["hiking", "music"]
        }
      };

      const state = initFromForm(form);
      const softFeatures = state.softPrefs.map((p) => p.feature);

      expect(softFeatures).toContain("lifestyle.pets");
      expect(softFeatures).toContain("lifestyle.diet");
      expect(softFeatures).toContain("lifestyle.fitness");
      expect(softFeatures).toContain("lifestyle.outdoorsy"); // from "hiking"
      expect(softFeatures).toContain("lifestyle.nightlife"); // from "music"
    });
  });


  describe("applyAnswer", () => {
    const { applyAnswer } = require("../src/profileState");
    const mockState = () => ({
      hardConstraints: {},
      softPrefs: [],
      latentVector: new Array(12).fill(0),
      askedQuestions: [],
      evidenceLog: [],
      implicitSignals: {},
      runtime: {}
    });

    it("should process hard constraints", () => {
      const state = mockState();
      const question = {
        id: "q1",
        kind: "single",
        text: "What is your max distance?",
        choices: ["10", "50", "100"],
        reveals: [
          { feature: "geo.max_distance_km", weight: 1, kind: "hard" }
        ],
        depends_on: [],
        when: () => true
      };

      const answer = {
        question,
        choice: "50"
      };

      const newState = applyAnswer(state, answer);
      expect(newState.hardConstraints.maxDistanceKm).toBe(50);
      expect(newState.askedQuestions).toContain("q1");
      expect(newState.evidenceLog.map((e: any) => e.slot)).toContain("geo.max_distance_km");
    });

    it("should process soft preferences and update latent vector", () => {
      const state = mockState();
      const question = {
        id: "q2",
        kind: "single",
        text: "Do you like hiking?",
        choices: ["yes", "no"],
        reveals: [
          { feature: "lifestyle.outdoorsy", weight: 0.8, confidenceBoost: 0.5, kind: "soft" }
        ],
        depends_on: [],
        when: () => true
      };

      const answer = {
        question,
        choice: "yes"
      };

      const newState = applyAnswer(state, answer);

      const outdoorsyPref = newState.softPrefs.find((p: any) => p.feature === "lifestyle.outdoorsy");
      expect(outdoorsyPref).toBeDefined();
      expect(outdoorsyPref?.weight).toBeCloseTo(0.8);
      expect(outdoorsyPref?.confidence).toBeCloseTo(0.5);

      // latentVector should not be all 0s anymore
      expect(newState.latentVector.some((v: number) => v !== 0)).toBe(true);
    });

    it("should process bestworst questions", () => {
      const state = mockState();
      const question = {
        id: "q3",
        kind: "bestworst",
        text: "What is your best/worst trait?",
        choices: ["A", "B", "C"],
        reveals: [
          { feature: "trait.a", weight: 0.5 },
          { feature: "trait.b", weight: 0.5 },
          { feature: "trait.c", weight: 0.5 }
        ],
        depends_on: [],
        when: () => true
      };

      const answer = {
        question,
        best: "A",
        worst: "B"
      };

      const newState = applyAnswer(state, answer);

      const traitA = newState.softPrefs.find((p: any) => p.feature === "trait.a");
      expect(traitA?.weight).toBeGreaterThan(0); // Boosted

      const traitB = newState.softPrefs.find((p: any) => p.feature === "trait.b");
      expect(traitB?.weight).toBeLessThan(0); // Penalized
    });
  });


  describe("applySlateSelection", () => {
    const { applySlateSelection } = require("../src/profileState");
    const mockState = () => ({
      hardConstraints: {},
      softPrefs: [],
      latentVector: new Array(12).fill(0),
      askedQuestions: [],
      evidenceLog: [],
      implicitSignals: {},
      runtime: {}
    });

    it("should update implicit signals and soft preferences from a candidate", () => {
      const state = mockState();
      const candidate = {
        id: "c1",
        displayName: "Alice",
        attributes: {},
        embedding: [],
        attractivenessWeights: [
          { feature: "lifestyle.fitness", weight: 0.8, confidence: 0.6 }
        ],
        lifestyle: {
          pets: "yes"
        }
      };

      const newState = applySlateSelection(state, candidate);

      expect(newState.implicitSignals["slate_pick:c1"]).toBe(1);

      const fitnessPref = newState.softPrefs.find((p: any) => p.feature === "lifestyle.fitness");
      expect(fitnessPref).toBeDefined();
      expect(fitnessPref?.weight).toBeCloseTo(0.8);

      const petsPref = newState.softPrefs.find((p: any) => p.feature === "lifestyle.pets");
      expect(petsPref).toBeDefined();
      expect(petsPref?.weight).toBeGreaterThan(0);

      expect(newState.evidenceLog.map((e: any) => e.slot)).toContain("slate_pick.lifestyle.fitness");
      expect(newState.evidenceLog.map((e: any) => e.slot)).toContain("lifestyle.pets");
    });
  });

  describe("utility functions", () => {
    const { hasConfident, wasAsked, needsAnyOf, hasHighSignalPreference } = require("../src/profileState");

    it("hasConfident should check hard constraints and soft preferences", () => {
      const state = {
        hardConstraints: {
          maxDistanceKm: 100,
          dealbreakers: {
            "lifestyle.smoking": "no"
          }
        },
        softPrefs: [
          { feature: "lifestyle.pets", weight: 0.8, confidence: 0.8 },
          { feature: "lifestyle.diet", weight: 0.5, confidence: 0.4 }
        ]
      };

      expect(hasConfident(state, "geo.max_distance_km")).toBe(true);
      expect(hasConfident(state, "dealbreakers.lifestyle.smoking")).toBe(true);
      expect(hasConfident(state, "dealbreakers.lifestyle.pets")).toBe(false);

      expect(hasConfident(state, "lifestyle.pets", 0.7)).toBe(true);
      expect(hasConfident(state, "lifestyle.pets", 0.9)).toBe(false); // Threshold higher than confidence
      expect(hasConfident(state, "lifestyle.diet", 0.5)).toBe(false); // Threshold higher than confidence
    });

    it("wasAsked should return true if question id is in askedQuestions", () => {
      const state = { askedQuestions: ["q1", "q2"] };
      expect(wasAsked(state, "q1")).toBe(true);
      expect(wasAsked(state, "q3")).toBe(false);
    });

    it("needsAnyOf should return true if any key lacks confidence", () => {
      const state = {
        hardConstraints: { maxDistanceKm: 100 },
        softPrefs: [
          { feature: "lifestyle.pets", weight: 0.8, confidence: 0.8 }
        ]
      };

      expect(needsAnyOf(state, ["geo.max_distance_km", "lifestyle.pets"])).toBe(false);
      expect(needsAnyOf(state, ["geo.max_distance_km", "dealbreakers.smoking"])).toBe(true);
    });

    it("hasHighSignalPreference should check for strong soft preferences", () => {
      const stateWithout = {
        softPrefs: [
          { feature: "lifestyle.diet", weight: 0.2, confidence: 0.8 }, // Low weight
          { feature: "lifestyle.pets", weight: 0.8, confidence: 0.4 }  // Low confidence
        ]
      };

      expect(hasHighSignalPreference(stateWithout)).toBe(false);

      const stateWith = {
        softPrefs: [
          { feature: "lifestyle.fitness", weight: 0.8, confidence: 0.8 }
        ]
      };

      expect(hasHighSignalPreference(stateWith)).toBe(true);
    });
  });
});
