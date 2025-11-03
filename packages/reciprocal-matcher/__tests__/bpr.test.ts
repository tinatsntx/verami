import fs from "fs";
import os from "os";
import path from "path";
import { ReciprocalMatcher, recordFeedback } from "../src";
import { __resetTrainerForTests } from "../src/bpr";

describe("BPR trainer integration", () => {
  afterEach(() => {
    __resetTrainerForTests({ intervalMs: 0, autoStart: false, checkpointPath: path.join(os.tmpdir(), "rm-bpr-reset.json") });
    jest.useRealTimers();
  });

  it("improves NDCG@10 after processing likes", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bpr-ndcg-"));
    const checkpointPath = path.join(tmpDir, "bpr.ckpt.json");
    const trainer = __resetTrainerForTests({ intervalMs: 0, autoStart: false, checkpointPath });

    const matcher = new ReciprocalMatcher({ topN: 5 });
    const user = {
      id: "user-123",
      traits: {
        relationship_intent: { value: "long_term", confidence: 0.8 },
        distance_preference_miles: { value: 25, confidence: 0.7 },
        weekend_energy: { value: "outdoors", confidence: 0.6 }
      }
    };

    const candidates = [
      {
        id: "cand-alpha",
        profileText: "Long term minded innovator who loves long bike rides",
        metadata: { distanceMiles: 10, replyRate: 0.7 }
      },
      {
        id: "cand-beta",
        profileText: "Exploring casually, enjoys nightlife",
        metadata: { distanceMiles: 12, replyRate: 0.65 }
      },
      {
        id: "cand-preferred",
        profileText: "Serious about commitment and spends weekends hiking",
        metadata: { distanceMiles: 18, replyRate: 0.55 }
      },
      {
        id: "cand-delta",
        profileText: "Looking for pen pals, far away",
        metadata: { distanceMiles: 120, replyRate: 0.4 }
      }
    ];

    const baseline = matcher.topN(user, candidates, 4);
    const baselineScore = ndcgAtK(baseline.map((entry) => entry.id), new Set(["cand-preferred"]), 4);

    for (let i = 0; i < 6; i += 1) {
      recordFeedback({ userId: "user-123", candId: "cand-preferred", event: "like", ts: Date.now() + i });
    }
    recordFeedback({ userId: "user-123", candId: "cand-alpha", event: "skip", ts: Date.now() + 10 });
    recordFeedback({ userId: "user-123", candId: "cand-beta", event: "skip", ts: Date.now() + 11 });

    trainer.flush();

    const post = matcher.topN(user, candidates, 4);
    const postScore = ndcgAtK(post.map((entry) => entry.id), new Set(["cand-preferred"]), 4);

    expect(postScore).toBeGreaterThan(baselineScore + 0.05);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("rotates checkpoint atomically and is deterministic under mocked clock", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bpr-ckpt-"));
    const checkpointPath = path.join(tmpDir, "bpr.ckpt.json");

    jest.useFakeTimers();
    jest.setSystemTime(new Date("2025-01-01T00:00:00Z"));

    const trainerA = __resetTrainerForTests({ intervalMs: 0, autoStart: false, checkpointPath });
    const emitBatch = () => {
      recordFeedback({ userId: "user-1", candId: "cand-1", event: "like", ts: Date.now() });
      recordFeedback({ userId: "user-1", candId: "cand-2", event: "skip", ts: Date.now() });
      recordFeedback({ userId: "user-2", candId: "cand-1", event: "reply", ts: Date.now() });
    };

    emitBatch();
    emitBatch();

    trainerA.flush();
    const snapshotA = fs.readFileSync(checkpointPath, "utf8");
    JSON.parse(snapshotA);

    fs.unlinkSync(checkpointPath);

    jest.setSystemTime(new Date("2025-01-01T00:00:00Z"));
    const trainerB = __resetTrainerForTests({ intervalMs: 0, autoStart: false, checkpointPath });
    emitBatch();
    emitBatch();
    trainerB.flush();

    const snapshotB = fs.readFileSync(checkpointPath, "utf8");
    expect(snapshotB).toBe(snapshotA);
    JSON.parse(snapshotB);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});

function ndcgAtK(order: string[], relevant: Set<string>, k: number): number {
  const limit = Math.min(order.length, k);
  let dcg = 0;
  for (let i = 0; i < limit; i += 1) {
    const id = order[i];
    const rel = relevant.has(id) ? 1 : 0;
    if (rel === 0) continue;
    dcg += (Math.pow(2, rel) - 1) / Math.log2(i + 2);
  }
  const ideal = Array.from({ length: limit }, (_, i) => (i < relevant.size ? 1 : 0));
  let idealDcg = 0;
  for (let i = 0; i < ideal.length; i += 1) {
    const rel = ideal[i];
    if (rel === 0) continue;
    idealDcg += (Math.pow(2, rel) - 1) / Math.log2(i + 2);
  }
  if (idealDcg === 0) return 1;
  return dcg / idealDcg;
}




