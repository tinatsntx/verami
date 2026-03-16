import crypto from "crypto";

import { normalizeMatchRankingVariant } from "../services/matchRankingRollout";
import { buildExplanations } from "./explanations";
import { evaluateCandidates, rankCandidates, type CandidateSnapshot, type MatchContext } from "./matchingEngine";

export type RankerContext = MatchContext & { userId: string };

export type RankedCandidate = {
  candidate: CandidateSnapshot;
  score: number;
  reasons: string[];
  conflicts: string[];
};

export type RankerResult = {
  items: RankedCandidate[];
  diagnostics?: Record<string, unknown>;
};

export type Ranker = {
  key: string;
  rank: (candidates: CandidateSnapshot[], context: RankerContext, limit: number) => Promise<RankerResult>;
};

const CONTROL_REASON = "shows promising alignment on long-term partnership priorities.";
const CONTROL_CONFLICT = "No major conflicts identified from stored fields.";

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function hashToUnit(seed: string): number {
  const digest = crypto.createHash("sha256").update(seed).digest("hex");
  return Number.parseInt(digest.slice(0, 8), 16) / 0xffffffff;
}

function buildControlItems(candidates: CandidateSnapshot[], limit: number): RankedCandidate[] {
  return candidates.slice(0, limit).map((candidate) => ({
    candidate,
    score: 75,
    reasons: [`${candidate.name} ${CONTROL_REASON}`],
    conflicts: [CONTROL_CONFLICT],
  }));
}

const controlRanker: Ranker = {
  key: "control",
  rank: async (candidates, _context, limit) => {
    return {
      items: buildControlItems(candidates, limit),
      diagnostics: { method: "control_v0" },
    };
  },
};

const stabilityRanker: Ranker = {
  key: "stability",
  rank: async (candidates, context, limit) => {
    const ranked = rankCandidates(candidates, context, limit);
    if (!ranked.length) {
      return { items: buildControlItems(candidates, limit), diagnostics: { method: "deterministic_v1_fallback" } };
    }
    const items = ranked.map((entry) => ({
      candidate: entry.candidate,
      score: clampScore(entry.score),
      reasons: entry.reasons,
      conflicts: entry.conflicts,
    }));
    return { items, diagnostics: { method: "deterministic_v1" } };
  },
};

const sparkRanker: Ranker = {
  key: "spark",
  rank: async (candidates, context, limit) => {
    const analyses = evaluateCandidates(candidates, context);
    if (!analyses.length) {
      return { items: buildControlItems(candidates, limit), diagnostics: { method: "spark_jitter_v1_fallback" } };
    }
    const scored = analyses.map((analysis) => {
      const spark = (hashToUnit(`${context.userId}:${analysis.candidate.id}`) - 0.5) * 4;
      return {
        analysis,
        sparkScore: analysis.score + spark,
      };
    });
    scored.sort((a, b) => b.sparkScore - a.sparkScore);
    const items = scored.slice(0, limit).map(({ analysis }) => {
      const explanations = buildExplanations(analysis, context);
      return {
        candidate: analysis.candidate,
        score: clampScore(analysis.score),
        reasons: explanations.reasons.length
          ? explanations.reasons
          : [`${analysis.candidate.displayName ?? analysis.candidate.name} ${CONTROL_REASON}`],
        conflicts: explanations.conflicts.length ? explanations.conflicts : [CONTROL_CONFLICT],
      };
    });
    if (!items.length) {
      return { items: buildControlItems(candidates, limit), diagnostics: { method: "spark_jitter_v1_fallback" } };
    }
    return { items, diagnostics: { method: "spark_jitter_v1", jitterRange: "+/-2" } };
  },
};

export function getRankerForVariant(variant: string): Ranker {
  const normalized = normalizeMatchRankingVariant(variant);
  if (normalized === "spark") return sparkRanker;
  if (normalized === "stability") return stabilityRanker;
  if (normalized === "holdout") return controlRanker;
  if (normalized === "control") return controlRanker;
  return controlRanker;
}
