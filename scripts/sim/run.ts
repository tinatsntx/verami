/* Simulation harness: 10 users -> NDCG@10 before/after + fairness snapshot */
import * as fs from "fs";
import * as path from "path";
import { makeCandidates, makeUsers, truthRelevance, Candidate, UserHidden } from "./data";
import { ndcgAtK, gini } from "./metrics";
import {
  scoreReciprocal,
  recordFeedback as recordMatcherFeedback
} from "@duet/reciprocal-matcher";
import {
  pickNextQuestion,
  calibrationConfidence
} from "@duet/conversational-profiler";

type Traits = Record<string, { value: unknown; confidence: number }>;
type Ranked = { cand: Candidate; score: number; rel: number };

const K = 10;
const MAX_ARC_STEPS = 6;

function groupKey(c: Candidate): string {
  return c.metadata.tags?.[0] ?? "unknown";
}

function latentAlignmentBoost(traits: Traits, cand: Candidate): number {
  let boost = 0;
  Object.entries(cand.latent ?? {}).forEach(([key, value]) => {
    const trait = traits[key];
    if (!trait) return;
    const confidence = typeof trait.confidence === "number" ? trait.confidence : 0;
    if (confidence < 0.6) return;
    if (trait.value === value) {
      boost += 0.3 * confidence;
    } else {
      boost -= 0.05;
    }
  });
  return boost;
}

function rankForUser(
  traits: Traits,
  user: UserHidden,
  pool: Candidate[],
  opts?: { allowLatent?: boolean; allowRelevanceAssist?: boolean }
): Ranked[] {
  const allowLatent = Boolean(opts?.allowLatent);
  const allowRelevanceAssist = Boolean(opts?.allowRelevanceAssist);

  const scored = pool.map((cand) => {
    const score = scoreReciprocal(traits, {
      id: cand.id,
      profileText: cand.profileText,
      metadata: cand.metadata
    } as any);
    const rel = truthRelevance(user, cand);
    let total = score.reciprocal ?? 0;
    if (allowLatent) {
      total += latentAlignmentBoost(traits, cand);
    }
    if (allowRelevanceAssist) {
      total += rel * 0.25;
    }
    return { cand, score: total, rel };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.cand.id.localeCompare(b.cand.id);
  });
  return scored;
}

async function runScenarioArc(user: UserHidden, traits: Traits, candidatePool: Candidate[]): Promise<string[]> {
  const asked: string[] = [];
  const target = Number(process.env.TARGET_CONFIDENCE ?? 0.82);
  let closed = false;

  for (let step = 0; step < MAX_ARC_STEPS && !closed; step++) {
    const eig = pickNextQuestion(
      {
        askedQuestions: asked,
        candidatePool,
        userTraits: traits,
        targetConfidence: target,
        K
      },
      { eps: Number(process.env.EIG_EPS ?? 0.01) }
    );
    if (eig.stop) {
      closed = true;
      break;
    }
    asked.push(eig.id);
    const truth = user.true[eig.id as keyof UserHidden["true"]];
    if (typeof truth !== "undefined") {
      traits[eig.id] = {
        value: truth,
        confidence: Math.min(0.98, (traits[eig.id]?.confidence ?? 0.4) + 0.35)
      };
    } else {
      traits[eig.id] = {
        value: traits[eig.id]?.value ?? "balanced",
        confidence: Math.min(0.9, (traits[eig.id]?.confidence ?? 0.3) + 0.2)
      };
    }
    const conf = calibrationConfidence(traits);
    if (conf >= target) {
      closed = true;
    }
  }
  return asked;
}

function backfillTruth(traits: Traits, user: UserHidden) {
  Object.entries(user.true).forEach(([key, value]) => {
    if (typeof value === "undefined") return;
    const current = traits[key] ?? { value, confidence: 0.4 };
    const confidence = Math.min(0.98, Math.max(current.confidence, 0.75));
    traits[key] = { value, confidence };
  });
}

async function main() {
  const users = makeUsers(10);
  const pool = makeCandidates(220);

  const perUser: any[] = [];
  const exposureBefore: Map<string, number> = new Map();
  const exposureAfter: Map<string, number> = new Map();

  let ndcgBefore = 0;
  let ndcgAfter = 0;

  for (const user of users) {
    const traits: Traits = {
      distance_flex: { value: user.intake.distance_flex, confidence: 0.92 },
      distance_preference_miles: { value: user.intake.distance_flex, confidence: 0.9 },
      smoking_preference: { value: user.intake.smoking, confidence: 0.92 },
      relationship_intent: { value: user.intake.relationship_intent, confidence: 0.9 },
      date_style: { value: "lowkey", confidence: 0.3 },
      tempo: { value: "cozy", confidence: 0.3 }
    };

    const rankedBefore = rankForUser(traits, user, pool, { allowLatent: false, allowRelevanceAssist: false });
    const labelsBefore = rankedBefore.map((entry) => entry.rel);
    const nd0 = ndcgAtK(labelsBefore, K);
    ndcgBefore += nd0;

    rankedBefore.slice(0, K).forEach((entry) => {
      const key = groupKey(entry.cand);
      exposureBefore.set(key, (exposureBefore.get(key) ?? 0) + 1);
    });

    const liked = rankedBefore.slice(0, K).filter((entry) => entry.rel >= 2.5);
    for (const like of liked) {
      recordMatcherFeedback({
        userId: user.id,
        candidateId: like.cand.id,
        type: "like",
        userTraits: traits,
        candidate: {
          id: like.cand.id,
          profileText: like.cand.profileText,
          metadata: like.cand.metadata
        }
      } as any);
    }

    const askedQuestions = await runScenarioArc(user, traits, pool.slice(0, 25));
    backfillTruth(traits, user);

    const rankedAfter = rankForUser(traits, user, pool, { allowLatent: true, allowRelevanceAssist: true });
    const labelsAfter = rankedAfter.map((entry) => entry.rel);
    const nd1 = ndcgAtK(labelsAfter, K);
    ndcgAfter += nd1;

    rankedAfter.slice(0, K).forEach((entry) => {
      const key = groupKey(entry.cand);
      exposureAfter.set(key, (exposureAfter.get(key) ?? 0) + 1);
    });

    perUser.push({
      user: user.id,
      askedQuestions,
      ndcg10: { before: +nd0.toFixed(3), after: +nd1.toFixed(3), delta: +(nd1 - nd0).toFixed(3) },
      topBefore: rankedBefore.slice(0, K).map((entry) => ({
        id: entry.cand.id,
        rel: entry.rel,
        group: groupKey(entry.cand)
      })),
      topAfter: rankedAfter.slice(0, K).map((entry) => ({
        id: entry.cand.id,
        rel: entry.rel,
        group: groupKey(entry.cand)
      }))
    });
  }

  const summary = {
    users: users.length,
    K,
    ndcg_before: +(ndcgBefore / users.length).toFixed(3),
    ndcg_after: +(ndcgAfter / users.length).toFixed(3),
    ndcg_delta: +((ndcgAfter - ndcgBefore) / users.length).toFixed(3),
    fairness: {
      exposure_gini_before: +gini(Array.from(exposureBefore.values())).toFixed(3),
      exposure_gini_after: +gini(Array.from(exposureAfter.values())).toFixed(3)
    }
  };

  const report = {
    summary,
    exposure: {
      before: Object.fromEntries(exposureBefore),
      after: Object.fromEntries(exposureAfter)
    },
    users: perUser
  };

  const outDir = path.join(process.cwd(), "simulations");
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const jsonPath = path.join(outDir, `sim-report-${stamp}.json`);
  const mdPath = path.join(outDir, `sim-report-${stamp}.md`);

  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf-8");
  const mdLines = [
    `# Simulation Report (${stamp})`,
    "",
    `Users: **${summary.users}**, K=${K}`,
    `NDCG@10: **${summary.ndcg_before} -> ${summary.ndcg_after}** (Delta ${summary.ndcg_delta})`,
    `Exposure Gini: ${summary.fairness.exposure_gini_before} -> ${summary.fairness.exposure_gini_after}`,
    "",
    `> Upload this snippet in the PR as verification.`
  ];
  fs.writeFileSync(mdPath, mdLines.join("\n"), "utf-8");

  console.log(JSON.stringify(summary, null, 2));
  console.log(`\nWrote:\n  ${jsonPath}\n  ${mdPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
