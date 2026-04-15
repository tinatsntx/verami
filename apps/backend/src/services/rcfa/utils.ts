export function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export function mulberry32(seed: number): () => number {
  let t = seed + 0x6d2b79f5;
  return () => {
    t += 0x6d2b79f5;
    let result = Math.imul(t ^ (t >>> 15), t | 1);
    result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
    return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleWithSeed<T>(items: T[], seed: number): T[] {
  const rng = mulberry32(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function ensureSpacing(order: string[], pairs: Array<{ a: string; b: string }>, minGap: number): string[] {
  const working = [...order];
  const maxPasses = Math.max(1, working.length * Math.max(1, pairs.length));

  for (let pass = 0; pass < maxPasses; pass += 1) {
    let changed = false;
    pairs.forEach(({ a, b }) => {
      let idxA = working.indexOf(a);
      let idxB = working.indexOf(b);
      if (idxA === -1 || idxB === -1) {
        return;
      }
      if (idxA > idxB) {
        [idxA, idxB] = [idxB, idxA];
      }
      if (idxB - idxA >= minGap) {
        return;
      }
      const target = Math.min(working.length - 1, idxA + minGap);
      const [moved] = working.splice(idxB, 1);
      working.splice(target, 0, moved);
      changed = true;
    });
    if (!changed) {
      break;
    }
  }

  return working;
}
