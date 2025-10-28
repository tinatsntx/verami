export type QuestionKind = "bestworst" | "triad" | "single";

export type EvidenceSource = "form" | "chat" | "implicit";

export interface QuestionCard {
  id: string;
  displayName: string;
  summary?: string;
  age?: number;
  distanceKm?: number;
  photoUrl?: string;
  score?: number;
  extras?: Record<string, unknown>;
}

export interface ProfileSlot {
  key: string;
  value: unknown;
}

export interface HardConstraints {
  seeking?: string[];
  ageRange?: [number, number];
  maxDistanceKm?: number;
  dealbreakers?: Record<string, unknown>;
  orientation?: string[];
  [key: string]: unknown;
}

export interface FeatureWeight {
  feature: string;
  weight: number;
  confidence: number;
}

export interface FeatureRevelation {
  feature: string;
  weight: number;
  confidenceBoost?: number;
  valueMap?: Record<string, unknown>;
  kind?: "hard" | "soft";
}

export interface Question {
  id: string;
  kind: QuestionKind;
  text: string;
  choices: string[];
  cards?: QuestionCard[];
  reveals: FeatureRevelation[];
  depends_on: string[];
  when(state: ProfileState): boolean;
  dealbreaker?: boolean;
  estimatedSeconds?: number;
  optional?: boolean;
}

export interface Answer {
  question: Question;
  choice?: string;
  best?: string;
  worst?: string;
  selected?: string[];
  metadata?: Record<string, unknown>;
}

export interface Evidence {
  slot: string;
  source: EvidenceSource;
  value: unknown;
  timestamp: number;
}

export interface ProfileState {
  hardConstraints: HardConstraints;
  softPrefs: FeatureWeight[];
  latentVector: number[];
  askedQuestions: string[];
  evidenceLog: Evidence[];
  implicitSignals: Record<string, number>;
  runtime: ProfilerRuntime;
}

export interface Candidate {
  id: string;
  displayName: string;
  summary?: string;
  age?: number;
  distanceKm?: number;
  lifestyle?: Record<string, unknown>;
  traits?: Record<string, unknown>;
  attributes: Record<string, unknown>;
  embedding: number[];
  photoUrl?: string;
  attractivenessWeights?: FeatureWeight[];
}

export interface SlateEntry {
  id: string;
  displayName: string;
  summary?: string;
  age?: number;
  photoUrl?: string;
  score?: number;
  extras?: Record<string, unknown>;
}

export interface ProposedTurnMeta {
  confidence?: number;
  stopReason?: string;
  [key: string]: unknown;
}

export interface ProposedTurn {
  message: string;
  question?: Question;
  slate?: SlateEntry[];
  meta?: ProposedTurnMeta;
}

export interface TwoTowerIndex {
  addProfile(candidate: Candidate): void;
  query(userEmbedding: number[], k: number): Candidate[];
}

export type GroupFn = (candidate: Candidate) => string;

export interface ScoredCandidate {
  candidate: Candidate;
  score: number;
}

export interface ProfilerRuntime {
  topSignature?: string;
  topSignatureStreak?: number;
  triadPool?: QuestionCard[];
  triadEligibility?: Record<string, boolean>;
  lastSlateReason?: string;
  adHocQuestions?: Record<string, Question>;
}
