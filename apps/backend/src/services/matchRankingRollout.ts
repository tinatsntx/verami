import { normalizeAllocation } from "./experimentService";

export const RCFA_MATCH_VARIANT_SUFFIX = "_rcfa";

export function normalizeMatchRankingVariant(variant: string): string {
  const normalized = variant.trim().toLowerCase();
  if (normalized.endsWith(RCFA_MATCH_VARIANT_SUFFIX)) {
    return normalized.slice(0, -RCFA_MATCH_VARIANT_SUFFIX.length);
  }
  if (normalized === "rcfa_on") {
    return "stability";
  }
  return normalized;
}

export function experimentVariantEnablesRcfaRanking(variant: string): boolean {
  const normalized = variant.trim().toLowerCase();
  return normalized === "rcfa_on" || normalized.endsWith(RCFA_MATCH_VARIANT_SUFFIX);
}

export function summarizeMatchRankingAllocation(rawAllocation: unknown) {
  return normalizeAllocation(rawAllocation).map((entry) => ({
    variant: entry.variant,
    weight: entry.weight,
    baseVariant: normalizeMatchRankingVariant(entry.variant),
    rcfaRankingEnabled: experimentVariantEnablesRcfaRanking(entry.variant),
  }));
}
