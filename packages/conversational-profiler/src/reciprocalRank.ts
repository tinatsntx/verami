import { Candidate, ProfileState, ScoredCandidate } from "./types";

export function compatOneWay(user: ProfileState, candidate: Candidate): number {
  let score = 0;
  const { hardConstraints } = user;

  if (typeof candidate.distanceKm === "number" && typeof hardConstraints.maxDistanceKm === "number") {
    if (candidate.distanceKm > hardConstraints.maxDistanceKm) {
      return 0.01;
    }
    const distanceDiff = Math.max(0, hardConstraints.maxDistanceKm - candidate.distanceKm);
    score += distanceDiff * 0.02;
  }

  if (typeof candidate.age === "number" && Array.isArray(hardConstraints.ageRange)) {
    const [min, max] = hardConstraints.ageRange;
    if ((typeof min === "number" && candidate.age < min) || (typeof max === "number" && candidate.age > max)) {
      score -= 3;
    } else {
      score += 1;
    }
  }

  if (candidate.attributes) {
    for (const pref of user.softPrefs) {
      const value = readCandidateAttribute(candidate, pref.feature);
      if (value == null) continue;
      score += alignmentScore(pref.weight, pref.confidence, value);
    }
  }

  if (hardConstraints.dealbreakers) {
    Object.entries(hardConstraints.dealbreakers).forEach(([key, constraintValue]) => {
      const candidateValue = readCandidateAttribute(candidate, key);
      if (constraintValue == null || candidateValue == null) return;
      if (constraintValue === "any") return;
      if (Array.isArray(constraintValue)) {
        if (!constraintValue.includes(candidateValue)) {
          score -= 4;
        }
      } else if (candidateValue !== constraintValue) {
        score -= 4;
      }
    });
  }

  return logistic(score);
}

export function reciprocalScore(user: ProfileState, candidate: Candidate): number {
  const forward = compatOneWay(user, candidate);
  const backward = candidate.attractivenessWeights?.length
    ? candidatePerspective(user, candidate)
    : fallbackCandidatePerspective(user, candidate);
  const affinity = triadAffinity(user, candidate.id);
  const base = forward * backward;
  return base * (1 + affinity);
}

export function mmrDiversify(scoredCandidates: ScoredCandidate[], lambda = 0.3, topN = 20): ScoredCandidate[] {
  if (!scoredCandidates.length) return [];
  const remainder = [...scoredCandidates];
  const selected: ScoredCandidate[] = [];

  while (remainder.length && selected.length < topN) {
    let bestIndex = 0;
    let bestScore = Number.NEGATIVE_INFINITY;

    remainder.forEach((entry, index) => {
      const diversityPenalty = selected.length
        ? Math.max(...selected.map((chosen) => cosine(entry.candidate.embedding, chosen.candidate.embedding)))
        : 0;
      const mmrScore = lambda * entry.score - (1 - lambda) * diversityPenalty;
      if (mmrScore > bestScore) {
        bestScore = mmrScore;
        bestIndex = index;
      }
    });

    selected.push(remainder.splice(bestIndex, 1)[0]);
  }

  return selected;
}

function candidatePerspective(user: ProfileState, candidate: Candidate): number {
  let score = 0;
  candidate.attractivenessWeights?.forEach((weight) => {
    const userPref = user.softPrefs.find((pref) => pref.feature === weight.feature);
    const aligned = userPref ? alignmentScore(userPref.weight, userPref.confidence, "match") : 0.3;
    score += aligned * weight.weight;
  });
  return logistic(score);
}

function fallbackCandidatePerspective(user: ProfileState, candidate: Candidate): number {
  const base = compatOneWay(user, candidate);
  return (base + 0.6) / 1.6;
}

function triadAffinity(user: ProfileState, candidateId: string): number {
  let total = 0;
  const direct = user.implicitSignals[`triad_affinity:${candidateId}`] ?? 0;
  total += direct;
  for (const [key, value] of Object.entries(user.implicitSignals)) {
    if (!key.startsWith("triad_")) continue;
    if (key.startsWith("triad_affinity:")) continue;
    if (key.endsWith(`:${candidateId}`)) {
      total += value;
    }
  }
  if (!total) return 0;
  return Math.max(0, Math.min(total * 0.25, 0.9));
}

function alignmentScore(weight: number, confidence: number, value: unknown) {
  if (typeof value === "string") {
    return weight * confidence * (value.includes("no") ? 0.8 : 1);
  }
  if (typeof value === "number") {
    return weight * confidence * Math.sign(value);
  }
  return weight * confidence * 0.5;
}

function readCandidateAttribute(candidate: Candidate, feature: string): unknown {
  const parts = feature.split(".");
  let current: any = candidate.attributes;
  for (const part of parts) {
    if (current == null) {
      current = (candidate as any)[part];
    } else {
      current = current[part];
    }
    if (current == null) break;
  }
  return current;
}

function logistic(value: number) {
  return 1 / (1 + Math.exp(-value));
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const valueA = a[i] ?? 0;
    const valueB = b[i] ?? 0;
    dot += valueA * valueB;
    normA += valueA * valueA;
    normB += valueB * valueB;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
