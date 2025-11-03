import { rerankWithFairness, defaultGroupKey, makeMemoryExposureStore } from "../src/fairness";

const pool = [
  { id: "a1", metadata: { tags: ["A"], distanceMiles: 5 } },
  { id: "a2", metadata: { tags: ["A"], distanceMiles: 8 } },
  { id: "a3", metadata: { tags: ["A"], distanceMiles: 12 } },
  { id: "b1", metadata: { tags: ["B"], distanceMiles: 40 } },
  { id: "b2", metadata: { tags: ["B"], distanceMiles: 60 } },
  { id: "c1", metadata: { tags: ["C"], distanceMiles: 80 } }
];

test("xQuAD blend increases group coverage vs pure relevance", () => {
  const scored = [
    { id: "a1", relevance: 0.95 },
    { id: "a2", relevance: 0.93 },
    { id: "a3", relevance: 0.91 },
    { id: "b1", relevance: 0.7 },
    { id: "b2", relevance: 0.65 },
    { id: "c1", relevance: 0.6 }
  ];

  const pureTop3 = scored.slice(0, 3).map((s) => s.id);
  const store = makeMemoryExposureStore();
  const { ranked, metrics } = rerankWithFairness(scored, pool as any[], 3, store, {
    gamma: 0.3,
    groupKey: defaultGroupKey
  });

  const fairTop3 = ranked.map((r) => r.id);
  expect(fairTop3).not.toEqual(pureTop3);
  expect(metrics.group_coverage).toBeGreaterThan(1 / 3);
});

test("exposure cap reduces repeated top appearances", () => {
  const scored = [
    { id: "a1", relevance: 0.95 },
    { id: "b1", relevance: 0.9 },
    { id: "c1", relevance: 0.89 }
  ];
  const store = makeMemoryExposureStore();
  store.addImpressions(Array(10).fill("a1"));

  const { ranked } = rerankWithFairness(scored, pool as any[], 1, store, {
    gamma: 0.2,
    exposureCap: 10,
    penaltyPerExposure: 0.05
  });
  expect(ranked[0].id).not.toBe("a1");
});
