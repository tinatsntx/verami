/* eslint-disable @typescript-eslint/no-explicit-any */
export type Scored = { id: string; relevance: number };
export type Candidate = { id: string; metadata?: Record<string, any> };

export interface FairnessParams {
  gamma?: number;                 // diversity strength (0..1), default 0.2
  exposureCap?: number;           // hard cap per profile before penalization, default Infinity
  penaltyPerExposure?: number;    // linear penalty per prior impression, default 0.01
  groupKey?: (c: Candidate) => string[]; // how to derive groups/facets
}

export interface FairnessMetrics {
  exposure_gini: number;                // 0..1 (lower is fairer)
  group_coverage: number;               // distinct groups in topK / total groups in pool
  per_group: Record<string, number>;    // selected counts
  total_selected: number;               // K actually selected
}

export interface ExposureStore {
  get(id: string): number;
  addImpressions(ids: string[]): void;
  snapshot(): Record<string, number>;
}

export function makeMemoryExposureStore(): ExposureStore {
  const map = new Map<string, number>();
  return {
    get: (id) => map.get(id) ?? 0,
    addImpressions: (ids) => {
      for (const id of ids) {
        map.set(id, (map.get(id) ?? 0) + 1);
      }
    },
    snapshot: () => {
      const out: Record<string, number> = {};
      for (const [key, value] of map.entries()) {
        out[key] = value;
      }
      return out;
    }
  };
}

export const globalExposureStore = makeMemoryExposureStore();

function distBand(mi?: number): string {
  if (typeof mi !== "number" || Number.isNaN(mi)) return "dist:unknown";
  if (mi <= 10) return "dist:0-10";
  if (mi <= 25) return "dist:11-25";
  if (mi <= 50) return "dist:26-50";
  if (mi <= 100) return "dist:51-100";
  return "dist:100+";
}

export function defaultGroupKey(c: Candidate): string[] {
  const md = c?.metadata || {};
  const tags: string[] = Array.isArray((md as Record<string, unknown>).tags)
    ? (md as { tags: any[] }).tags.map((t: any) => `tag:${String(t)}`)
    : [];
  const band = distBand(typeof md.distanceMiles === "number" ? Number(md.distanceMiles) : undefined);
  const out = [...tags, band];
  return out.length ? out : ["group:unknown"];
}

function gini(values: number[]): number {
  const n = values.length;
  if (!n) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const sum = sorted.reduce((a, b) => a + b, 0);
  if (sum <= 0) return 0;
  let cum = 0;
  for (let i = 0; i < n; i += 1) {
    cum += sorted[i] * (i + 1);
  }
  return (2 * cum) / (n * sum) - (n + 1) / n;
}

function penaltyForExposure(prior: number, penaltyPerExposure: number): number {
  if (prior <= 0) return 0;
  return penaltyPerExposure * prior;
}

function diversityBoost(
  groups: string[],
  selectedGroupCounts: Map<string, number>,
  selectedCount: number
): number {
  if (selectedCount <= 0) return 1;
  const coverage = groups
    .map((g) => (selectedGroupCounts.get(g) ?? 0) / selectedCount)
    .reduce((acc, val) => acc + val, 0);
  const avgCoverage = coverage / groups.length;
  return 1 - avgCoverage;
}

/**
 * Greedy xQuAD/Î³-blend reranker with exposure cap/penalty.
 * scored: relevance-only initial list (length >= K)
 */
export function rerankWithFairness(
  scored: Scored[],
  allCandidates: Candidate[],
  K: number,
  store: ExposureStore = globalExposureStore,
  params: FairnessParams = {}
): { ranked: Scored[]; metrics: FairnessMetrics } {
  const gamma = typeof params.gamma === "number" ? params.gamma : 0.2;
  const exposureCap = typeof params.exposureCap === "number" ? params.exposureCap : Number.POSITIVE_INFINITY;
  const penaltyPerExposure = typeof params.penaltyPerExposure === "number" ? params.penaltyPerExposure : 0.01;
  const groupKey = params.groupKey ?? defaultGroupKey;

  const byId = new Map<string, Candidate>();
  for (const c of allCandidates) {
    if (c && typeof c.id === "string") {
      byId.set(c.id, c);
    }
  }

  const candGroups = new Map<string, string[]>();
  const poolGroups = new Set<string>();
  for (const s of scored) {
    const candidate = byId.get(s.id) ?? { id: s.id };
    const groups = groupKey(candidate) || ["group:unknown"];
    candGroups.set(s.id, groups);
    for (const group of groups) {
      poolGroups.add(group);
    }
  }

  const selected: Scored[] = [];
  const selectedGroupCounts = new Map<string, number>();
  const remaining = new Map(scored.map((s) => [s.id, s]));

  for (let i = 0; i < K && remaining.size > 0; i += 1) {
    let bestId: string | null = null;
    let bestScore = -Infinity;

    for (const [id, s] of remaining.entries()) {
      const priorExposure = store.get(id);
      const exposurePenalty = penaltyForExposure(priorExposure, penaltyPerExposure);
      const groups = candGroups.get(id) ?? ["group:unknown"];
      const diversity = diversityBoost(groups, selectedGroupCounts, selected.length);
      const blended = (1 - gamma) * s.relevance + gamma * diversity - exposurePenalty;

      const capped = priorExposure >= exposureCap ? blended - Math.abs(blended) - 1 : blended;
      if (capped > bestScore) {
        bestScore = capped;
        bestId = id;
      }
    }

    if (!bestId) break;
    const chosen = remaining.get(bestId);
    if (!chosen) {
      remaining.delete(bestId);
      continue;
    }
    remaining.delete(bestId);
    selected.push(chosen);

    const groups = candGroups.get(bestId) ?? ["group:unknown"];
    for (const group of groups) {
      selectedGroupCounts.set(group, (selectedGroupCounts.get(group) ?? 0) + 1);
    }
  }

  store.addImpressions(selected.map((s) => s.id));

  const snapshot = store.snapshot();
  const exposureValues = Object.values(snapshot);
  const exposure_gini = gini(exposureValues);
  const totalGroups = poolGroups.size || 1;
  const distinctGroups = new Set<string>();
  for (const picked of selected) {
    const groups = candGroups.get(picked.id) ?? ["group:unknown"];
    for (const group of groups) {
      distinctGroups.add(group);
    }
  }
  const group_coverage = distinctGroups.size / totalGroups;

  const per_group: Record<string, number> = {};
  for (const [group, count] of selectedGroupCounts.entries()) {
    per_group[group] = count;
  }

  return {
    ranked: selected,
    metrics: {
      exposure_gini,
      group_coverage,
      per_group,
      total_selected: selected.length
    }
  };
}

