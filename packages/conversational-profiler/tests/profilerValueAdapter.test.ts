import { profilerValuesAdapter, ProfilerAnswer } from "../src/profilerValueAdapter";

describe("profilerValuesAdapter", () => {
  it("should return an empty array for empty answers", () => {
    const answers: ProfilerAnswer[] = [];
    const result = profilerValuesAdapter(answers);
    expect(result.partnerValues).toEqual([]);
  });

  it("should handle 'single' type answers correctly", () => {
    const answers: ProfilerAnswer[] = [
      { type: "single", value: "funny" }, // maps to humor
      { type: "single", value: " KINDNESS " }, // maps to empathy (tests casing and whitespace)
      { type: "single", value: "unknown_value" } // ignored
    ];
    const result = profilerValuesAdapter(answers);
    expect(result.partnerValues).toEqual(expect.arrayContaining(["humor", "empathy"]));
    expect(result.partnerValues.length).toBe(2);
  });

  it("should handle 'bestworst' type answers correctly without worst", () => {
    const answers: ProfilerAnswer[] = [
      { type: "bestworst", best: ["dependable", "consistent"] } // both map to reliability
    ];
    const result = profilerValuesAdapter(answers);
    expect(result.partnerValues).toEqual(["reliability"]);
  });

  it("should handle 'bestworst' type answers correctly with worst", () => {
    const answers: ProfilerAnswer[] = [
      { type: "single", value: "integrity" }, // maps to honesty
      { type: "bestworst", best: ["explorer"], worst: ["honesty", "unknown_worst"] } // best: adventure, worst removes honesty
    ];
    const result = profilerValuesAdapter(answers);
    expect(result.partnerValues).toEqual(["adventure"]); // honesty should be removed
  });

  it("should handle 'triad' type answers correctly", () => {
    const answers: ProfilerAnswer[] = [
      { type: "triad", picks: ["driven", "curious", "unknown"] } // maps to ambition, intellect
    ];
    const result = profilerValuesAdapter(answers);
    expect(result.partnerValues).toEqual(expect.arrayContaining(["ambition", "intellect"]));
    expect(result.partnerValues.length).toBe(2);
  });

  it("should deduplicate canonical values", () => {
    const answers: ProfilerAnswer[] = [
      { type: "single", value: "humor" },
      { type: "single", value: "funny" },
      { type: "single", value: "playful" },
      { type: "bestworst", best: ["humor"] },
      { type: "triad", picks: ["funny"] }
    ];
    const result = profilerValuesAdapter(answers);
    expect(result.partnerValues).toEqual(["humor"]);
  });

  it("should not fail when 'worst' is omitted or empty", () => {
    const answers: ProfilerAnswer[] = [
      { type: "bestworst", best: ["kindness"], worst: [] }
    ];
    const result = profilerValuesAdapter(answers);
    expect(result.partnerValues).toEqual(["empathy"]);
  });
});
