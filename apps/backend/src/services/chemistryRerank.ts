import {
  computeChemistryV2PairFit,
  parseChemistryConsentV2,
  parseChemistryInsightsV2,
  type ChemistryInsightsV2,
} from './chemistryV2';

export const CHEMISTRY_RERANK_EXPERIMENT_KEY = 'chemistry_rerank_v1';

export const CHEMISTRY_RERANK_REASON_CODES = [
  'feature_disabled',
  'control_variant',
  'viewer_not_opted_in',
  'candidate_not_opted_in',
  'viewer_not_ready',
  'candidate_not_ready',
  'missing_data',
  'low_confidence',
  'stale',
  'outside_window',
  'below_threshold',
  'applied',
] as const;

export const CHEMISTRY_RERANK_MEMBER_REASON_CODES = [
  'feature_disabled',
  'control',
  'not_available',
  'low_signal',
  'outside_window',
  'applied',
] as const;

export type ChemistryRerankReasonCode = (typeof CHEMISTRY_RERANK_REASON_CODES)[number];
export type ChemistryRerankMemberReasonCode =
  (typeof CHEMISTRY_RERANK_MEMBER_REASON_CODES)[number];

export type ChemistryRerankState = 'ineligible' | 'suppressed' | 'applied';
export type ChemistryRerankMemberState = 'inactive' | 'eligible' | 'applied';
export type ChemistryRerankConfidenceBucket = 'low' | 'medium' | 'high';
export type ChemistryRerankBoostBand = 'none' | 'small' | 'medium';

export type ChemistryRerankTuning = {
  topWindowSize: number;
  scoreDeltaWindow: number;
  staleAfterDays: number;
  minConfidenceForRerank: number;
  highConfidenceThreshold: number;
  smallBoostScoreThreshold: number;
  mediumBoostScoreThreshold: number;
  smallBoost: number;
  mediumBoost: number;
};

export type ChemistryRerankDecision = {
  eligible: boolean;
  applied: boolean;
  state: ChemistryRerankState;
  reason: ChemistryRerankReasonCode;
  confidenceBucket: ChemistryRerankConfidenceBucket | null;
  boostBand: ChemistryRerankBoostBand;
  boost: number;
};

export type ChemistryRerankMemberSummary = {
  eligible: boolean;
  applied: boolean;
  state: ChemistryRerankMemberState;
  reason: ChemistryRerankMemberReasonCode;
  confidenceBucket: Exclude<ChemistryRerankConfidenceBucket, 'low'> | null;
  boostBand: ChemistryRerankBoostBand;
};

export type ChemistryRerankTruth = {
  chemistryStatus?: string | null;
  chemistryUpdatedAt?: Date | null;
  chemistryConsentJson?: unknown;
  chemistryInsightsJson?: unknown;
};

export type ChemistryRerankInput = {
  featureEnabled: boolean;
  experimentVariant: string;
  viewer: ChemistryRerankTruth;
  candidate: ChemistryRerankTruth;
  baselineRank: number;
  baselineScore: number;
  topScore: number;
  now?: Date;
};

const DEFAULT_TOP_WINDOW_SIZE = 8;
const DEFAULT_SCORE_DELTA_WINDOW = 6;
const DEFAULT_STALE_AFTER_DAYS = 45;
const DEFAULT_SMALL_BOOST = 1.5;
const DEFAULT_MEDIUM_BOOST = 3;
const MIN_CONFIDENCE_FOR_RERANK = 0.72;
const HIGH_CONFIDENCE_THRESHOLD = 0.86;
const SMALL_BOOST_SCORE_THRESHOLD = 0.48;
const MEDIUM_BOOST_SCORE_THRESHOLD = 0.72;

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parsePositiveNumber(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseFloat(raw ?? '');
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function resolveTopWindowSize(): number {
  return parsePositiveInt(process.env.CHEMISTRY_RERANK_TOP_WINDOW, DEFAULT_TOP_WINDOW_SIZE);
}

function resolveScoreDeltaWindow(): number {
  return parsePositiveNumber(
    process.env.CHEMISTRY_RERANK_SCORE_DELTA_WINDOW,
    DEFAULT_SCORE_DELTA_WINDOW,
  );
}

function resolveStaleAfterDays(): number {
  return parsePositiveInt(process.env.CHEMISTRY_RERANK_STALE_AFTER_DAYS, DEFAULT_STALE_AFTER_DAYS);
}

function resolveSmallBoost(): number {
  return parsePositiveNumber(process.env.CHEMISTRY_RERANK_SMALL_BOOST, DEFAULT_SMALL_BOOST);
}

function resolveMediumBoost(): number {
  const configured = parsePositiveNumber(
    process.env.CHEMISTRY_RERANK_MEDIUM_BOOST,
    DEFAULT_MEDIUM_BOOST,
  );
  return Math.max(configured, resolveSmallBoost());
}

export function resolveChemistryRerankTuning(): ChemistryRerankTuning {
  const smallBoost = resolveSmallBoost();
  const mediumBoost = Math.max(
    parsePositiveNumber(process.env.CHEMISTRY_RERANK_MEDIUM_BOOST, DEFAULT_MEDIUM_BOOST),
    smallBoost,
  );

  return {
    topWindowSize: resolveTopWindowSize(),
    scoreDeltaWindow: resolveScoreDeltaWindow(),
    staleAfterDays: resolveStaleAfterDays(),
    minConfidenceForRerank: MIN_CONFIDENCE_FOR_RERANK,
    highConfidenceThreshold: HIGH_CONFIDENCE_THRESHOLD,
    smallBoostScoreThreshold: SMALL_BOOST_SCORE_THRESHOLD,
    mediumBoostScoreThreshold: MEDIUM_BOOST_SCORE_THRESHOLD,
    smallBoost,
    mediumBoost,
  };
}

function round3(value: number): number {
  return Number(value.toFixed(3));
}

function readSelectedPhotoIds(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return [];
  }
  const candidate = value as Record<string, unknown>;
  if (!Array.isArray(candidate.selectedPhotoIds)) {
    return [];
  }
  return candidate.selectedPhotoIds.filter((item): item is string => typeof item === 'string');
}

function parseConsentForRerank(value: unknown) {
  const selectedPhotoIds = readSelectedPhotoIds(value);
  return parseChemistryConsentV2(value, selectedPhotoIds);
}

function resolveChemistryTimestamp(
  updatedAt: Date | null | undefined,
  insights: ChemistryInsightsV2 | null,
): Date | null {
  const insightDate = insights ? new Date(insights.generatedAt) : null;
  const hasInsightDate = insightDate && !Number.isNaN(insightDate.getTime()) ? insightDate : null;
  if (updatedAt && hasInsightDate) {
    return updatedAt > hasInsightDate ? updatedAt : hasInsightDate;
  }
  return updatedAt ?? hasInsightDate;
}

function toConfidenceBucket(value: number): ChemistryRerankConfidenceBucket {
  if (value >= HIGH_CONFIDENCE_THRESHOLD) {
    return 'high';
  }
  if (value >= MIN_CONFIDENCE_FOR_RERANK) {
    return 'medium';
  }
  return 'low';
}

function isStale(value: Date | null, now: Date): boolean {
  if (!value) {
    return true;
  }
  const ageMs = now.getTime() - value.getTime();
  return ageMs > resolveStaleAfterDays() * 24 * 60 * 60 * 1000;
}

function buildDecision(
  state: ChemistryRerankState,
  reason: ChemistryRerankReasonCode,
  confidenceBucket: ChemistryRerankConfidenceBucket | null,
  boostBand: ChemistryRerankBoostBand,
  boost: number,
  eligible = false,
): ChemistryRerankDecision {
  return {
    eligible,
    applied: state === 'applied',
    state,
    reason,
    confidenceBucket,
    boostBand,
    boost: round3(boost),
  };
}

export function buildChemistryRerankDecision(
  input: ChemistryRerankInput,
): ChemistryRerankDecision {
  if (!input.featureEnabled) {
    return buildDecision('suppressed', 'feature_disabled', null, 'none', 0, false);
  }

  if (input.experimentVariant !== 'assist') {
    return buildDecision('suppressed', 'control_variant', null, 'none', 0, true);
  }

  if (
    input.baselineRank >= resolveTopWindowSize() ||
    input.topScore - input.baselineScore > resolveScoreDeltaWindow()
  ) {
    return buildDecision('suppressed', 'outside_window', null, 'none', 0, true);
  }

  if ((input.viewer.chemistryStatus ?? 'off') !== 'ready') {
    return buildDecision('ineligible', 'viewer_not_ready', null, 'none', 0, false);
  }
  if ((input.candidate.chemistryStatus ?? 'off') !== 'ready') {
    return buildDecision('ineligible', 'candidate_not_ready', null, 'none', 0, false);
  }

  const viewerConsent = parseConsentForRerank(input.viewer.chemistryConsentJson);
  if (!viewerConsent?.enabled) {
    return buildDecision('ineligible', 'viewer_not_opted_in', null, 'none', 0, false);
  }
  const candidateConsent = parseConsentForRerank(input.candidate.chemistryConsentJson);
  if (!candidateConsent?.enabled) {
    return buildDecision('ineligible', 'candidate_not_opted_in', null, 'none', 0, false);
  }

  const viewerInsights = parseChemistryInsightsV2(input.viewer.chemistryInsightsJson);
  const candidateInsights = parseChemistryInsightsV2(input.candidate.chemistryInsightsJson);
  if (!viewerInsights || !candidateInsights) {
    return buildDecision('ineligible', 'missing_data', null, 'none', 0, false);
  }

  const now = input.now ?? new Date();
  if (
    isStale(resolveChemistryTimestamp(input.viewer.chemistryUpdatedAt, viewerInsights), now) ||
    isStale(resolveChemistryTimestamp(input.candidate.chemistryUpdatedAt, candidateInsights), now)
  ) {
    const minConfidence = Math.min(viewerInsights.confidence, candidateInsights.confidence);
    return buildDecision('ineligible', 'stale', toConfidenceBucket(minConfidence), 'none', 0, false);
  }

  const minConfidence = Math.min(viewerInsights.confidence, candidateInsights.confidence);
  const confidenceBucket = toConfidenceBucket(minConfidence);
  if (confidenceBucket === 'low') {
    return buildDecision('ineligible', 'low_confidence', confidenceBucket, 'none', 0, false);
  }

  const pairFit = computeChemistryV2PairFit(viewerInsights, candidateInsights);
  if (!pairFit) {
    return buildDecision('ineligible', 'missing_data', confidenceBucket, 'none', 0, false);
  }

  if (pairFit.score < SMALL_BOOST_SCORE_THRESHOLD) {
    return buildDecision('suppressed', 'below_threshold', confidenceBucket, 'none', 0, true);
  }

  if (confidenceBucket === 'high' && pairFit.score >= MEDIUM_BOOST_SCORE_THRESHOLD) {
    return buildDecision(
      'applied',
      'applied',
      confidenceBucket,
      'medium',
      resolveMediumBoost(),
      true,
    );
  }

  return buildDecision(
    'applied',
    'applied',
    confidenceBucket,
    'small',
    resolveSmallBoost(),
    true,
  );
}

export function buildChemistryRerankMemberSummary(
  decision: ChemistryRerankDecision,
): ChemistryRerankMemberSummary {
  if (decision.applied) {
    return {
      eligible: decision.eligible,
      applied: true,
      state: 'applied',
      reason: 'applied',
      confidenceBucket:
        decision.confidenceBucket === 'medium' || decision.confidenceBucket === 'high'
          ? decision.confidenceBucket
          : null,
      boostBand: decision.boostBand,
    };
  }

  if (decision.reason === 'control_variant') {
    return {
      eligible: decision.eligible,
      applied: false,
      state: 'eligible',
      reason: 'control',
      confidenceBucket: null,
      boostBand: 'none',
    };
  }

  if (decision.reason === 'outside_window') {
    return {
      eligible: decision.eligible,
      applied: false,
      state: 'eligible',
      reason: 'outside_window',
      confidenceBucket: null,
      boostBand: 'none',
    };
  }

  if (decision.reason === 'low_confidence' || decision.reason === 'below_threshold') {
    return {
      eligible: false,
      applied: false,
      state: 'inactive',
      reason: 'low_signal',
      confidenceBucket: null,
      boostBand: 'none',
    };
  }

  if (decision.reason === 'feature_disabled') {
    return {
      eligible: false,
      applied: false,
      state: 'inactive',
      reason: 'feature_disabled',
      confidenceBucket: null,
      boostBand: 'none',
    };
  }

  return {
    eligible: false,
    applied: false,
    state: 'inactive',
    reason: 'not_available',
    confidenceBucket: null,
    boostBand: 'none',
  };
}

export function parseChemistryRerankMemberSummary(
  value: unknown,
): ChemistryRerankMemberSummary | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  const state =
    candidate.state === 'inactive' || candidate.state === 'eligible' || candidate.state === 'applied'
      ? candidate.state
      : null;
  const reason =
    candidate.reason === 'feature_disabled' ||
    candidate.reason === 'control' ||
    candidate.reason === 'not_available' ||
    candidate.reason === 'low_signal' ||
    candidate.reason === 'outside_window' ||
    candidate.reason === 'applied'
      ? candidate.reason
      : null;
  const confidenceBucket =
    candidate.confidenceBucket === 'medium' || candidate.confidenceBucket === 'high'
      ? candidate.confidenceBucket
      : null;
  const boostBand =
    candidate.boostBand === 'none' ||
    candidate.boostBand === 'small' ||
    candidate.boostBand === 'medium'
      ? candidate.boostBand
      : null;

  if (!state || !reason || !boostBand) {
    return null;
  }

  return {
    eligible: Boolean(candidate.eligible),
    applied: Boolean(candidate.applied),
    state,
    reason,
    confidenceBucket,
    boostBand,
  };
}

export function parseChemistryRerankSummariesFromMatchSlate(
  value: unknown,
): Map<string, ChemistryRerankMemberSummary> {
  const result = new Map<string, ChemistryRerankMemberSummary>();
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return result;
  }

  const payload = value as Record<string, unknown>;
  if (payload.ok !== true || !Array.isArray(payload.items)) {
    return result;
  }

  for (const item of payload.items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      continue;
    }

    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || !record.id.trim().length) {
      continue;
    }

    const summary = parseChemistryRerankMemberSummary(record.chemistryRerank);
    if (summary) {
      result.set(record.id.trim(), summary);
    }
  }

  return result;
}
