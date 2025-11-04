export type TraitValue = string | number | boolean | string[] | number[] | boolean[] | Record<string, unknown> | null;
export type UserTraits = Record<string, { value: TraitValue; confidence: number }>;

export type CandidateInput = {
  id: string;
  profileText: string;
  metadata: Record<string, unknown>;
};

export type Vector = Map<string, number>;

const TOKEN_REGEX = /[a-z0-9]+/gi;

export function tokenize(text: string): string[] {
  if (!text) return [];
  return (text.match(TOKEN_REGEX) ?? []).map((token) => token.toLowerCase());
}

export function candidateFullText(candidate: CandidateInput): string {
  const metadataTokens = Object.values(candidate.metadata ?? {})
    .flatMap((value) => {
      if (typeof value === "string" || typeof value === "number") {
        return String(value);
      }
      if (Array.isArray(value)) {
        return value.map((entry) => String(entry));
      }
      return [];
    })
    .join(" ");
  return `${candidate.profileText || ""} ${metadataTokens}`.trim();
}

export function buildCandidateVector(candidate: CandidateInput): Vector {
  const tokens = tokenize(candidateFullText(candidate));
  const vector: Vector = new Map();
  const termCounts = new Map<string, number>();
  tokens.forEach((token) => {
    termCounts.set(token, (termCounts.get(token) ?? 0) + 1);
  });
  const total = tokens.length || 1;
  for (const [token, count] of termCounts.entries()) {
    vector.set(token, count / total);
  }
  return vector;
}

export function buildUserVector(traits: UserTraits): Vector {
  const vector: Vector = new Map();
  Object.entries(traits).forEach(([key, entry]) => {
    const confidence = clamp(entry?.confidence ?? 0.5);
    const baseToken = key.toLowerCase();
    const valueToken = `${baseToken}:${String(entry.value).toLowerCase()}`;
    vector.set(baseToken, (vector.get(baseToken) ?? 0) + confidence);
    vector.set(valueToken, (vector.get(valueToken) ?? 0) + confidence * 1.1);
  });
  return vector;
}

export function cosineSimilarity(a: Vector, b: Vector): number {
  const dot = dotProduct(a, b);
  const normA = magnitude(a);
  const normB = magnitude(b);
  if (normA === 0 || normB === 0) {
    return 0;
  }
  return dot / (normA * normB);
}

function dotProduct(a: Vector, b: Vector): number {
  let sum = 0;
  for (const [token, weight] of a.entries()) {
    const other = b.get(token);
    if (other != null) {
      sum += weight * other;
    }
  }
  return sum;
}

function magnitude(vector: Vector): number {
  let sum = 0;
  for (const weight of vector.values()) {
    sum += weight * weight;
  }
  return Math.sqrt(sum);
}

function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0.0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return Number(value.toFixed(3));
}
