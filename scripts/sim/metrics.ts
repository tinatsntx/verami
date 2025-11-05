/* Utility metrics: NDCG@K, exposure gini, group coverage */
export function ndcgAtK(labels: number[], k: number): number {
  const rel = labels.slice(0, k);
  const dcg = rel.reduce((s, v, i) => s + (Math.pow(2, v) - 1) / Math.log2(i + 2), 0);
  const ideal = labels.slice().sort((a, b) => b - a).slice(0, k);
  const idcg = ideal.reduce((s, v, i) => s + (Math.pow(2, v) - 1) / Math.log2(i + 2), 0);
  return idcg === 0 ? 0 : dcg / idcg;
}

export function gini(values: number[]): number {
  const xs = values.slice().sort((a, b) => a - b);
  const n = xs.length;
  const sum = xs.reduce((a, b) => a + b, 0);
  if (n === 0 || sum === 0) return 0;
  let cum = 0;
  let num = 0;
  for (let i = 0; i < n; i++) {
    cum += xs[i];
    num += (i + 1) * xs[i];
  }
  const B = num / sum;
  return Math.max(0, (n + 1 - 2 * B) / n);
}

export function groupCoverage<T>(items: T[], groupKey: (t: T) => string): number {
  const groups = new Set(items.map(groupKey));
  const covered = new Set(items.filter(Boolean).map(groupKey));
  return groups.size ? covered.size / groups.size : 0;
}
