/* eslint-disable @typescript-eslint/no-explicit-any */

export type SDS = { score: number; level: "low" | "med" | "high" };

export function socialDesirabilityScore(shortFormAnswers: Record<string, number>): SDS {
  const keys = ["sd1", "sd2", "sd3", "sd4", "sd5", "sd6"];
  const max = keys.length * 4;
  const sum = keys.reduce((acc, key) => acc + (Number(shortFormAnswers?.[key]) || 0), 0);
  const pct = max ? sum / max : 0;
  return {
    score: pct,
    level: pct >= 0.66 ? "high" : pct >= 0.33 ? "med" : "low"
  };
}

export function dampenConfidence<T extends Record<string, { value: any; confidence: number }>>(
  traits: T,
  sds: SDS,
  rate = Number(process.env.SDS_DAMPEN_RATE ?? 0.35)
): T {
  if (sds.level === "low") return traits;
  const factor = sds.level === "high" ? rate : rate * 0.5;
  const adjusted: Record<string, { value: any; confidence: number }> = {};
  Object.entries(traits).forEach(([key, entry]) => {
    const nextConfidence = clampConfidence(entry?.confidence ?? 0, factor);
    adjusted[key] = { ...entry, confidence: nextConfidence };
  });
  return adjusted as T;
}

export type AnchorResponse = { order: string[] };

export function vignetteOffset(order: string[], canonical: string[]): number {
  const keys = Array.from(new Set([...order, ...canonical]));
  const idxA = indexOrder(order);
  const idxB = indexOrder(canonical);
  let discord = 0;
  let total = 0;
  for (let i = 0; i < keys.length; i += 1) {
    for (let j = i + 1; j < keys.length; j += 1) {
      total += 1;
      const ai = idxA.get(keys[i]) ?? 0;
      const aj = idxA.get(keys[j]) ?? 0;
      const bi = idxB.get(keys[i]) ?? 0;
      const bj = idxB.get(keys[j]) ?? 0;
      if ((ai - aj) * (bi - bj) < 0) {
        discord += 1;
      }
    }
  }
  const tau = total ? 1 - (2 * discord) / total : 1;
  return clampOffset(-0.2 * ((tau - 1) / 2));
}

function clampConfidence(value: number, reduction: number): number {
  const next = value * (1 - reduction);
  if (next < 0) return 0;
  if (next > 1) return 1;
  return Number(next.toFixed(4));
}

function indexOrder(order: string[]) {
  return new Map(order.map((value, idx) => [value, idx]));
}

function clampOffset(value: number): number {
  if (value < -0.2) return -0.2;
  if (value > 0.2) return 0.2;
  return Number(value.toFixed(4));
}
