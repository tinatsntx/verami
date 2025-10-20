import { GroupFn, ScoredCandidate } from "./types";

export function exposureBalancer(
  candidates: ScoredCandidate[],
  groupFn: GroupFn,
  targetExposure: Record<string, number>
): ScoredCandidate[] {
  if (!candidates.length) return [];
  const totalTarget = Object.values(targetExposure).reduce((sum, value) => sum + value, 0) || candidates.length;
  const counts: Record<string, number> = {};
  const arranged: ScoredCandidate[] = [];
  const pool = [...candidates];

  while (pool.length) {
    let bestIndex = 0;
    let bestScore = Number.NEGATIVE_INFINITY;
    pool.forEach((entry, index) => {
      const group = groupFn(entry.candidate) ?? "default";
      const current = counts[group] ?? 0;
      const projected = (current + 1) / (arranged.length + 1);
      const targetRatio = (targetExposure[group] ?? 1) / totalTarget;
      const fairnessGap = targetRatio - projected;
      const composite = entry.score + fairnessGap * 2;
      if (composite > bestScore) {
        bestScore = composite;
        bestIndex = index;
      }
    });

    const chosen = pool.splice(bestIndex, 1)[0];
    arranged.push(chosen);
    const group = groupFn(chosen.candidate) ?? "default";
    counts[group] = (counts[group] ?? 0) + 1;
  }

  return arranged;
}

export function epsilonGreedyInject(
  candidates: ScoredCandidate[],
  eps = 0.05
): ScoredCandidate[] {
  if (!candidates.length) return candidates;
  const count = Math.max(1, Math.floor(candidates.length * eps));
  if (count >= candidates.length) return candidates;

  const exploitation = candidates.slice(0, candidates.length - count);
  const explorationPool = candidates.slice(candidates.length - count);

  const injected: ScoredCandidate[] = [];
  const pool = [...explorationPool];
  while (pool.length) {
    const index = Math.floor(Math.random() * pool.length);
    injected.push(pool.splice(index, 1)[0]);
  }

  const merged: ScoredCandidate[] = [];
  let exploitIndex = 0;
  let injectIndex = 0;
  while (exploitIndex < exploitation.length || injectIndex < injected.length) {
    if (exploitIndex < exploitation.length) {
      merged.push(exploitation[exploitIndex]);
      exploitIndex += 1;
    }
    if (injectIndex < injected.length) {
      merged.push(injected[injectIndex]);
      injectIndex += 1;
    }
  }

  return merged;
}
