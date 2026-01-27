import type { RcfaParticipantView, RcfaResponsePayload, RcfaScoringKey, RcfaValidityReport } from "./types";

type ResponseRecord = {
  itemId: string;
  payload: RcfaResponsePayload;
  responseTimeMs?: number | null;
};

const likertMap: Record<string, number> = {
  "strongly disagree": 1,
  disagree: 2,
  neutral: 3,
  "neither agree nor disagree": 3,
  agree: 4,
  "strongly agree": 5,
};

function toLikertValue(payload: RcfaResponsePayload): number | null {
  if (!payload || typeof payload !== "object") return null;
  const raw = (payload as { value?: unknown }).value;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return clampLikert(raw);
  }
  if (typeof raw === "string") {
    const normalized = raw.trim().toLowerCase();
    if (normalized in likertMap) {
      return likertMap[normalized];
    }
    const numeric = Number(raw);
    if (Number.isFinite(numeric)) {
      return clampLikert(numeric);
    }
  }
  return null;
}

function clampLikert(value: number): number {
  return Math.max(1, Math.min(5, Math.round(value)));
}

function reverseIfNeeded(value: number, reverse: boolean): number {
  return reverse ? 6 - value : value;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

function longestRun(values: number[]): number {
  if (!values.length) return 0;
  let longest = 1;
  let current = 1;
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] === values[i - 1]) {
      current += 1;
      longest = Math.max(longest, current);
    } else {
      current = 1;
    }
  }
  return longest;
}

export function evaluateValidity(
  scoringKey: RcfaScoringKey,
  participantView: RcfaParticipantView,
  responses: ResponseRecord[],
  medianResponseTimeMs: number,
  totalResponseTimeMs: number,
): RcfaValidityReport {
  const responseMap = new Map<string, ResponseRecord>();
  responses.forEach((response) => responseMap.set(response.itemId, response));

  const validity = scoringKey.validity_scales ?? {};
  const itemMap = scoringKey.item_map ?? {};

  const attentionFailed: string[] = [];
  const attentionChecks = validity.attention_checks?.rules ?? [];
  attentionChecks.forEach((rule: { id: string; correct_response: string }) => {
    const response = responseMap.get(rule.id);
    if (!response) return;
    const value = toLikertValue(response.payload);
    if (value == null) return;
    const expected = likertMap[rule.correct_response.trim().toLowerCase()];
    if (!expected) return;
    if (value !== expected) {
      attentionFailed.push(rule.id);
    }
  });

  let impressionManagement: RcfaValidityReport["impressionManagement"] = "none";
  const imItems = validity.impression_management?.items ?? [];
  const imScores: number[] = [];
  let imExtreme = 0;
  imItems.forEach((itemId: string) => {
    const response = responseMap.get(itemId);
    if (!response) return;
    const raw = toLikertValue(response.payload);
    if (raw == null) return;
    const reverse = Boolean(itemMap[itemId]?.reverse);
    const value = reverseIfNeeded(raw, reverse);
    imScores.push(value);
    if ((itemId === "Q047" || itemId === "Q048") && value >= 5) {
      imExtreme += 1;
    }
  });
  const imMean = imScores.length ? imScores.reduce((sum, v) => sum + v, 0) / imScores.length : 0;
  if (imMean >= 4.25 || imExtreme >= 2) {
    impressionManagement = "high";
  } else if (imMean >= 4.0 || imExtreme >= 1) {
    impressionManagement = "moderate";
  }

  const inconsistencyPairs: Array<{ a: string; b: string; diff: number }> = [];
  const pairRules = validity.inconsistency_index?.pairs ?? [];
  pairRules.forEach((pair: { a: string; b: string }) => {
    const responseA = responseMap.get(pair.a);
    const responseB = responseMap.get(pair.b);
    if (!responseA || !responseB) return;
    const rawA = toLikertValue(responseA.payload);
    const rawB = toLikertValue(responseB.payload);
    if (rawA == null || rawB == null) return;
    const valA = reverseIfNeeded(rawA, Boolean(itemMap[pair.a]?.reverse));
    const valB = reverseIfNeeded(rawB, Boolean(itemMap[pair.b]?.reverse));
    const diff = Math.abs(valA - valB);
    if (diff >= 2) {
      inconsistencyPairs.push({ a: pair.a, b: pair.b, diff });
    }
  });

  const responsePatternFlags: string[] = [];
  const likertItems = responses
    .filter((response) => {
      const format = String(itemMap[response.itemId]?.format ?? "").toLowerCase();
      return format.startsWith("likert5");
    })
    .map((response) => ({
      id: response.itemId,
      value: toLikertValue(response.payload),
      reverse: Boolean(itemMap[response.itemId]?.reverse),
    }))
    .filter((entry) => entry.value != null) as Array<{ id: string; value: number; reverse: boolean }>;

  const likertValues = likertItems.map((entry) => entry.value);
  if (likertValues.length) {
    const counts: Record<number, number> = {};
    likertValues.forEach((value) => {
      counts[value] = (counts[value] ?? 0) + 1;
    });
    const maxCount = Math.max(...Object.values(counts));
    if (maxCount / likertValues.length >= 0.8 || longestRun(likertValues) >= 12) {
      responsePatternFlags.push("straight_lining");
    }
    const extremeCount = likertValues.filter((value) => value <= 1 || value >= 5).length;
    if (extremeCount / likertValues.length >= 0.85) {
      responsePatternFlags.push("extreme_responding");
    }
    const nonReversed = likertItems.filter((entry) => !entry.reverse).map((entry) => entry.value);
    const reversed = likertItems.filter((entry) => entry.reverse).map((entry) => entry.value);
    const mean = (values: number[]) => (values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0);
    if (mean(nonReversed) >= 4.5 && mean(reversed) >= 4.5) {
      responsePatternFlags.push("acquiescence");
    }
  }

  const speedingFlag = medianResponseTimeMs > 0 && medianResponseTimeMs < 1200;

  let dataQualityScore = 100;
  if (attentionFailed.length) {
    dataQualityScore -= Math.min(attentionFailed.length * 25, 50);
  }
  if (impressionManagement === "moderate") dataQualityScore -= 10;
  if (impressionManagement === "high") dataQualityScore -= 20;
  const diff2 = inconsistencyPairs.filter((pair) => pair.diff >= 2).length;
  const diff3 = inconsistencyPairs.filter((pair) => pair.diff >= 3).length;
  if (diff2) {
    dataQualityScore -= Math.min(diff2 * 5 + diff3 * 5, 25);
  }
  if (responsePatternFlags.includes("straight_lining")) dataQualityScore -= 10;
  if (responsePatternFlags.includes("extreme_responding")) dataQualityScore -= 8;
  if (responsePatternFlags.includes("acquiescence")) dataQualityScore -= 8;
  if (speedingFlag) dataQualityScore -= 15;
  dataQualityScore = Math.max(0, Math.min(100, dataQualityScore));

  let interpretability: RcfaValidityReport["interpretability"] = "INTERPRETABLE";
  if (dataQualityScore < 65) interpretability = "NOT_INTERPRETABLE";
  else if (dataQualityScore < 80) interpretability = "CAUTION";

  const flags: RcfaValidityReport["flags"] = [];
  if (attentionFailed.length) {
    flags.push({ id: "attention_checks", level: attentionFailed.length > 1 ? "high" : "moderate", message: "Attention checks missed." });
  }
  if (impressionManagement !== "none") {
    flags.push({ id: "impression_management", level: impressionManagement, message: "Responses suggest impression management." });
  }
  if (inconsistencyPairs.length >= 2) {
    flags.push({ id: "inconsistency", level: inconsistencyPairs.some((pair) => pair.diff >= 3) ? "high" : "moderate", message: "Some answers conflict with earlier responses." });
  }
  responsePatternFlags.forEach((flag) => {
    flags.push({ id: flag, level: "moderate", message: "Response pattern may reduce interpretability." });
  });
  if (speedingFlag) {
    flags.push({ id: "speeding", level: "moderate", message: "Responses were very fast." });
  }

  return {
    attentionFailed,
    impressionManagement,
    inconsistencyPairs,
    responsePatternFlags,
    speedingFlag,
    dataQualityScore,
    interpretability,
    flags,
  };
}
