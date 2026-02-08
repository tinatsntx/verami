import type { RcfaScoringKey, RcfaResponsePayload } from "./types";

type RawScore = {
  sum: number;
  count: number;
};

export type ScoringResult = {
  constructScores: Record<string, { score: number; count: number; uncertainty: number }>;
  preferenceProfile: Record<string, string | null>;
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function toLikertScore(value: number): number {
  return clamp(value, 1, 5);
}

function getPayloadValue(payload: RcfaResponsePayload, key: string): unknown {
  if (!payload || typeof payload !== "object") return undefined;
  return (payload as Record<string, unknown>)[key];
}

function normalizeLikertLabel(value: string): number | null {
  const label = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (label === "strongly disagree") return 1;
  if (label === "disagree") return 2;
  if (label === "neutral" || label === "neither agree nor disagree") return 3;
  if (label === "agree") return 4;
  if (label === "strongly agree") return 5;
  return null;
}

function normalizeLikertResponse(payload: RcfaResponsePayload): number | null {
  const direct = getPayloadValue(payload, "value");
  const numeric = typeof direct === "number" ? direct : Number(direct);
  if (Number.isFinite(numeric)) {
    return toLikertScore(numeric);
  }
  if (typeof direct === "string") {
    return normalizeLikertLabel(direct);
  }
  return null;
}

function normalizeChoice(payload: RcfaResponsePayload): string | null {
  const choice = getPayloadValue(payload, "choice");
  if (typeof choice === "string") {
    return choice.trim().toUpperCase();
  }
  return null;
}

function normalizeAPoints(payload: RcfaResponsePayload): number | null {
  const raw = getPayloadValue(payload, "aPoints");
  const numeric = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(numeric)) return null;
  return clamp(Math.round(numeric), 0, 10);
}

function applyScore(rawScores: Record<string, RawScore>, construct: string, value: number, weight = 1) {
  const record = rawScores[construct] ?? { sum: 0, count: 0 };
  record.sum += value * weight;
  record.count += weight;
  rawScores[construct] = record;
}

export function scoreResponses(
  scoringKey: RcfaScoringKey,
  responses: Array<{ itemId: string; payload: RcfaResponsePayload }>,
): ScoringResult {
  const responseMap = new Map<string, RcfaResponsePayload>();
  responses.forEach((response) => responseMap.set(response.itemId, response.payload));
  const rawScores: Record<string, RawScore> = {};
  const preferenceProfile: Record<string, string | null> = {};

  const itemMap = scoringKey.item_map ?? {};

  Object.entries(itemMap).forEach(([itemId, itemConfig]) => {
    const payload = responseMap.get(itemId);
    if (!payload) return;
    if ((payload as { notApplicable?: boolean }).notApplicable) {
      return;
    }

    const format = String(itemConfig.format ?? "").toLowerCase();
    if (format === "likert5" || format === "likert5_attention_check") {
      const raw = normalizeLikertResponse(payload);
      if (raw == null) return;
      const reverse = Boolean(itemConfig.reverse);
      const score = reverse ? 6 - raw : raw;
      const construct = String(itemConfig.construct ?? "");
      if (construct) {
        applyScore(rawScores, construct, score, Number(itemConfig.weight ?? 1));
      }
      return;
    }

    if (format === "forced_choice_pair") {
      const choice = normalizeChoice(payload);
      if (!choice) return;
      const branch = choice === "A" ? itemConfig.A : itemConfig.B;
      if (!branch) return;
      const construct = String(branch.construct ?? "");
      const direction = Number(branch.direction ?? 0);
      const weight = Number(branch.weight ?? 1);
      if (construct) {
        const score = toLikertScore(3 + direction);
        applyScore(rawScores, construct, score, weight);
      }
      return;
    }

    if (format === "scenario_sjt") {
      const choice = normalizeChoice(payload);
      if (!choice) return;
      const option = itemConfig.option_scoring?.[choice];
      if (!option || typeof option !== "object") return;
      Object.entries(option as Record<string, number>).forEach(([construct, value]) => {
        const score = toLikertScore(3 + Number(value));
        applyScore(rawScores, construct, score, 1);
      });
      return;
    }

    if (format === "allocation_10") {
      const aPoints = normalizeAPoints(payload);
      if (aPoints == null) return;
      const bPoints = 10 - aPoints;
      const mapping = itemConfig.mapping ?? {};
      const aMap = mapping.A ?? {};
      const bMap = mapping.B ?? {};
      Object.entries(aMap as Record<string, number>).forEach(([construct, weight]) => {
        const score = toLikertScore(1 + (aPoints / 10) * 4);
        applyScore(rawScores, construct, score, Number(weight ?? 1));
      });
      Object.entries(bMap as Record<string, number>).forEach(([construct, weight]) => {
        const score = toLikertScore(1 + (bPoints / 10) * 4);
        applyScore(rawScores, construct, score, Number(weight ?? 1));
      });
      return;
    }

    if (format === "preference" || format === "preference_single_select") {
      const value = getPayloadValue(payload, "value");
      const variable = String(itemConfig.variable ?? "");
      if (variable) {
        preferenceProfile[variable] = value == null ? null : String(value);
      }
      return;
    }
  });

  const constructScores: Record<string, { score: number; count: number; uncertainty: number }> = {};
  scoringKey.constructs.forEach((construct) => {
    const record = rawScores[construct.id];
    if (!record || record.count === 0) {
      return;
    }
    const score = record.sum / record.count;
    constructScores[construct.id] = {
      score,
      count: record.count,
      uncertainty: Number((1 / Math.sqrt(record.count)).toFixed(3)),
    };
  });

  // Ensure preference defaults for any declared preferences.
  const preferenceItems = scoringKey.forms?.preferences_optional?.items ?? [];
  preferenceItems.forEach((itemId) => {
    const config = itemMap[itemId];
    if (!config) return;
    const variable = String(config.variable ?? "");
    if (variable && preferenceProfile[variable] === undefined) {
      preferenceProfile[variable] = null;
    }
  });

  return { constructScores, preferenceProfile };
}

