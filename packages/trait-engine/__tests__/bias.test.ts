import { socialDesirabilityScore, dampenConfidence, vignetteOffset, type SDS } from "../src/bias";

describe("socialDesirabilityScore", () => {
  it("calculates a low score for empty answers", () => {
    const sds = socialDesirabilityScore({});
    expect(sds).toEqual({ score: 0, level: "low" });
  });

  it("calculates a low score when under 33%", () => {
    const sds = socialDesirabilityScore({ sd1: 1, sd2: 1 });
    // sum = 2, max = 24. pct = 2/24 = 0.083
    expect(sds).toEqual({ score: 2/24, level: "low" });
  });

  it("calculates a med score when 33% to 65%", () => {
    const sds = socialDesirabilityScore({ sd1: 2, sd2: 2, sd3: 2, sd4: 2 });
    // sum = 8, max = 24. pct = 8/24 = 0.333
    expect(sds).toEqual({ score: 8/24, level: "med" });
  });

  it("calculates a high score when >= 66%", () => {
    const sds = socialDesirabilityScore({ sd1: 3, sd2: 3, sd3: 3, sd4: 3, sd5: 2, sd6: 2 });
    // sum = 16, max = 24. pct = 16/24 = 0.666...
    expect(sds).toEqual({ score: 16/24, level: "high" });
  });

  it("ignores non-sd keys", () => {
    const sds = socialDesirabilityScore({ foo: 100, sd1: 4 });
    // sum = 4, max = 24
    expect(sds).toEqual({ score: 4/24, level: "low" });
  });
});

describe("dampenConfidence", () => {
  const traits = {
    traitA: { value: "A", confidence: 0.8 },
    traitB: { value: "B", confidence: 1.0 },
    traitC: { value: "C", confidence: 0.5 },
  };

  it("returns original traits for 'low' SDS", () => {
    const result = dampenConfidence(traits, { score: 0.1, level: "low" });
    expect(result).toEqual(traits);
  });

  it("dampens traits using full rate for 'high' SDS", () => {
    const sds: SDS = { score: 0.8, level: "high" };
    // With rate = 0.35, the factor is 0.35
    // nextConfidence = confidence * (1 - 0.35) = confidence * 0.65
    const result = dampenConfidence(traits, sds, 0.35);
    expect(result.traitA.confidence).toBeCloseTo(0.8 * 0.65, 4);
    expect(result.traitB.confidence).toBeCloseTo(1.0 * 0.65, 4);
    expect(result.traitC.confidence).toBeCloseTo(0.5 * 0.65, 4);
  });

  it("dampens traits using half rate for 'med' SDS", () => {
    const sds: SDS = { score: 0.5, level: "med" };
    // With rate = 0.35, the factor is 0.35 * 0.5 = 0.175
    // nextConfidence = confidence * (1 - 0.175) = confidence * 0.825
    const result = dampenConfidence(traits, sds, 0.35);
    expect(result.traitA.confidence).toBeCloseTo(0.8 * 0.825, 4);
    expect(result.traitB.confidence).toBeCloseTo(1.0 * 0.825, 4);
    expect(result.traitC.confidence).toBeCloseTo(0.5 * 0.825, 4);
  });

  it("clamps confidence between 0 and 1", () => {
    const weirdTraits = {
      traitUnder: { value: "U", confidence: -0.5 },
      traitOver: { value: "O", confidence: 1.5 },
    };
    const result = dampenConfidence(weirdTraits, { score: 0.9, level: "high" }, 0.5);
    // factor = 0.5. nextConfidence = confidence * 0.5
    // -0.5 * 0.5 = -0.25 -> clamped to 0
    // 1.5 * 0.5 = 0.75 -> inside 0-1, so 0.75? Wait, clampConfidence code:
    // next = value * (1 - reduction)
    // if next < 0 return 0
    // if next > 1 return 1
    // for confidence 1.5, reduction 0.5 => next = 1.5 * (1 - 0.5) = 0.75
    // Actually, wait, let's see what the original function does.
    expect(result.traitUnder.confidence).toBe(0);
    expect(result.traitOver.confidence).toBe(0.75);
  });

  it("uses process.env.SDS_DAMPEN_RATE as default rate", () => {
    process.env.SDS_DAMPEN_RATE = "0.5";
    const sds: SDS = { score: 0.8, level: "high" };
    const result = dampenConfidence(traits, sds);
    expect(result.traitA.confidence).toBeCloseTo(0.8 * 0.5, 4);
    delete process.env.SDS_DAMPEN_RATE;
  });
});

describe("vignetteOffset", () => {
  it("returns 0 for identical order", () => {
    const order = ["a", "b", "c"];
    const offset = vignetteOffset(order, order);
    expect(offset).toBe(0);
  });

  it("returns offset for opposite order", () => {
    const order = ["a", "b", "c"];
    const canonical = ["c", "b", "a"];
    const offset = vignetteOffset(order, canonical);
    // Keys length = 3
    // Pairs:
    // a,b => idxA: 0,1. idxB: 2,1. (0-1)*(2-1) = -1 * 1 = -1 < 0 (discord)
    // a,c => idxA: 0,2. idxB: 2,0. (0-2)*(2-0) = -2 * 2 = -4 < 0 (discord)
    // b,c => idxA: 1,2. idxB: 1,0. (1-2)*(1-0) = -1 * 1 = -1 < 0 (discord)
    // Total = 3, Discord = 3
    // tau = 1 - 2*3/3 = 1 - 2 = -1
    // clampOffset(-0.2 * ((-1 - 1)/2)) = clampOffset(-0.2 * -1) = clampOffset(0.2) = 0.2
    expect(offset).toBe(0.2);
  });

  it("handles empty arrays", () => {
    const offset = vignetteOffset([], []);
    expect(offset).toBe(0);
  });

  it("handles partial overlaps gracefully", () => {
    const order = ["a", "b"];
    const canonical = ["b", "c"];
    const offset = vignetteOffset(order, canonical);
    // keys = ["a", "b", "c"]
    // Pairs:
    // a,b => A: 0,1. B: 0,0. (ai-aj)=-1. (bi-bj)=0. Prod=0 (not < 0)
    // a,c => A: 0,0. B: 0,1. (ai-aj)=0. (bi-bj)=-1. Prod=0
    // b,c => A: 1,0. B: 0,1. (ai-aj)=1. (bi-bj)=-1. Prod=-1 < 0 (discord)
    // total = 3, discord = 1
    // tau = 1 - 2*1/3 = 1/3
    // val = -0.2 * ((1/3 - 1)/2) = -0.2 * (-2/3 / 2) = -0.2 * -1/3 = 0.06666
    expect(offset).toBeCloseTo(0.0667, 4);
  });
});
