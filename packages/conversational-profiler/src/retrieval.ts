import { Candidate, ProfileState, TwoTowerIndex } from "./types";

const DEFAULT_DIM = 12;

export class InMemoryTwoTowerIndex implements TwoTowerIndex {
  private readonly candidates: Candidate[] = [];

  addProfile(candidate: Candidate): void {
    this.candidates.push(candidate);
  }

  query(userEmbedding: number[], k: number): Candidate[] {
    if (!this.candidates.length) return [];
    const normalized = normalize(userEmbedding);
    const scored = this.candidates.map((candidate) => {
      const similarity = cosine(normalized, normalize(candidate.embedding));
      return { candidate, similarity };
    });
    scored.sort((a, b) => b.similarity - a.similarity);
    return scored.slice(0, Math.min(k, scored.length)).map((entry) => entry.candidate);
  }
}

export function retrieveCandidates(state: ProfileState, index: TwoTowerIndex, k = 2000): Candidate[] {
  const embedding = userEmbedding(state);
  return index.query(embedding, k);
}

export function userEmbedding(state: ProfileState): number[] {
  const vector = [...state.latentVector];
  if (!vector.length) {
    for (let i = 0; i < DEFAULT_DIM; i += 1) {
      vector.push(0);
    }
  }

  state.softPrefs.forEach((pref) => {
    const basis = hashFeature(pref.feature);
    for (let i = 0; i < vector.length; i += 1) {
      vector[i] += basis[i] * pref.weight * pref.confidence;
    }
  });

  Object.entries(state.implicitSignals).forEach(([key, value]) => {
    const basis = hashFeature(`implicit.${key}`);
    for (let i = 0; i < vector.length; i += 1) {
      vector[i] += basis[i] * value * 0.1;
    }
  });

  const normalized = normalize(vector);
  if (normalized.every((value) => value === 0)) {
    const fallbackLength = normalized.length || DEFAULT_DIM;
    const fallback = new Array(fallbackLength).fill(0);
    fallback[0] = 1;
    return fallback;
  }
  return normalized;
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

function normalize(values: number[]): number[] {
  const norm = Math.hypot(...values);
  if (!norm) return values.map(() => 0 as number);
  return values.map((value) => value / norm);
}

function hashFeature(feature: string): number[] {
  const vector: number[] = [];
  let hashed = hash(feature);
  for (let i = 0; i < DEFAULT_DIM; i += 1) {
    hashed = (hashed * 1103515245 + 12345) % 2 ** 31;
    vector.push(Math.sin(hashed));
  }
  return vector;
}

function hash(input: string): number {
  let hashValue = 0;
  for (let i = 0; i < input.length; i += 1) {
    hashValue = (hashValue << 5) - hashValue + input.charCodeAt(i);
    hashValue |= 0;
  }
  return Math.abs(hashValue) + 1;
}
