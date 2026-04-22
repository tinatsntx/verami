import { chemistryV2MatchRankingEnabled } from '../config/flags';
import { getJourneyExperimentDefinition } from '../domain/experiments/journeyExperiments';
import { prisma } from '../db/prisma';
import {
  CHEMISTRY_RERANK_EXPERIMENT_KEY,
  parseChemistryRerankMemberSummary,
  resolveChemistryRerankTuning,
  type ChemistryRerankBoostBand,
  type ChemistryRerankMemberReasonCode,
  type ChemistryRerankMemberState,
  type ChemistryRerankMemberSummary,
  type ChemistryRerankTuning,
} from './chemistryRerank';

type ChemistryRerankBreakdownItem<T extends string> = {
  key: T;
  count: number;
  percentage: number | null;
};

type ChemistryRerankVariantOutcomeSummary = {
  type: string;
  count: number;
};

export type ChemistryRerankVariantEvaluation = {
  variant: string;
  assignments: number;
  exposures: number;
  outcomes: ChemistryRerankVariantOutcomeSummary[];
};

export type ChemistryRerankSlateEvaluation = {
  totalSlates: number;
  totalCandidates: number;
  summarizedCandidates: number;
  missingCandidateSummaries: number;
  eligible: number;
  applied: number;
  suppressed: number;
  inactive: number;
  applicationRateWithinEligible: number | null;
  states: ChemistryRerankBreakdownItem<ChemistryRerankMemberState>[];
  reasons: ChemistryRerankBreakdownItem<ChemistryRerankMemberReasonCode>[];
  confidenceBuckets: ChemistryRerankBreakdownItem<'medium' | 'high' | 'not_surfaced'>[];
  boostBands: ChemistryRerankBreakdownItem<ChemistryRerankBoostBand>[];
};

export type ChemistryRerankEvaluation = {
  key: string;
  featureEnabled: boolean;
  experiment: {
    id: string;
    key: string;
    active: boolean;
    startAt: string | null;
    endAt: string | null;
    variants: string[];
  } | null;
  tuning: ChemistryRerankTuning;
  slateSummary: ChemistryRerankSlateEvaluation;
  variants: ChemistryRerankVariantEvaluation[];
};

type CounterMap<T extends string> = Map<T, number>;

function incrementCounter<T extends string>(counter: CounterMap<T>, key: T) {
  counter.set(key, (counter.get(key) ?? 0) + 1);
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function buildBreakdown<T extends string>(
  values: readonly T[],
  counts: CounterMap<T>,
  total: number,
): ChemistryRerankBreakdownItem<T>[] {
  return values.map((key) => ({
    key,
    count: counts.get(key) ?? 0,
    percentage: total > 0 ? round2(((counts.get(key) ?? 0) / total) * 100) : null,
  }));
}

function parseMatchSlatePayload(
  value: unknown,
): Array<Record<string, unknown>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return [];
  }

  const payload = value as Record<string, unknown>;
  if (payload.ok !== true || !Array.isArray(payload.items)) {
    return [];
  }

  return payload.items.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === 'object' && !Array.isArray(item),
  );
}

function isMissingKnownTable(error: unknown, tableTokens: string[]): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const candidate = error as { code?: unknown; message?: unknown; meta?: Record<string, unknown> };
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const table = typeof candidate.meta?.table === 'string' ? candidate.meta.table.toLowerCase() : '';
  const message = typeof candidate.message === 'string' ? candidate.message.toLowerCase() : '';
  if (
    tableTokens.some((token) => table.includes(token.toLowerCase()) || message.includes(token.toLowerCase()))
  ) {
    return true;
  }
  if (code === 'P2021') {
    return true;
  }
  return message.includes('does not exist') || message.includes('not found');
}

function isMissingMatchSlateTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ['matchslate', 'match_slates']);
}

export function summarizeChemistryRerankSlateSamples(params: {
  totalSlates: number;
  totalCandidates: number;
  summaries: ChemistryRerankMemberSummary[];
}): ChemistryRerankSlateEvaluation {
  const stateCounts = new Map<ChemistryRerankMemberState, number>();
  const reasonCounts = new Map<ChemistryRerankMemberReasonCode, number>();
  const confidenceCounts = new Map<'medium' | 'high' | 'not_surfaced', number>();
  const boostCounts = new Map<ChemistryRerankBoostBand, number>();

  for (const summary of params.summaries) {
    incrementCounter(stateCounts, summary.state);
    incrementCounter(reasonCounts, summary.reason);
    incrementCounter(
      confidenceCounts,
      summary.confidenceBucket ?? 'not_surfaced',
    );
    incrementCounter(boostCounts, summary.boostBand);
  }

  const eligible = params.summaries.filter((summary) => summary.eligible).length;
  const applied = params.summaries.filter((summary) => summary.applied).length;
  const suppressed = params.summaries.filter(
    (summary) => summary.state === 'eligible' && !summary.applied,
  ).length;
  const inactive = params.summaries.filter((summary) => summary.state === 'inactive').length;

  return {
    totalSlates: params.totalSlates,
    totalCandidates: params.totalCandidates,
    summarizedCandidates: params.summaries.length,
    missingCandidateSummaries: Math.max(params.totalCandidates - params.summaries.length, 0),
    eligible,
    applied,
    suppressed,
    inactive,
    applicationRateWithinEligible: eligible > 0 ? round2((applied / eligible) * 100) : null,
    states: buildBreakdown(
      ['inactive', 'eligible', 'applied'] as const,
      stateCounts,
      params.summaries.length,
    ),
    reasons: buildBreakdown(
      ['feature_disabled', 'control', 'not_available', 'low_signal', 'outside_window', 'applied'] as const,
      reasonCounts,
      params.summaries.length,
    ),
    confidenceBuckets: buildBreakdown(
      ['medium', 'high', 'not_surfaced'] as const,
      confidenceCounts,
      params.summaries.length,
    ),
    boostBands: buildBreakdown(
      ['none', 'small', 'medium'] as const,
      boostCounts,
      params.summaries.length,
    ),
  };
}

export function summarizeChemistryRerankVariants(params: {
  variants: readonly string[];
  assignments: Array<{ variant: string; count: number }>;
  exposures: Array<{ variant: string; count: number }>;
  outcomes: Array<{ variant: string; type: string; count: number }>;
  outcomeTypes: readonly string[];
}): ChemistryRerankVariantEvaluation[] {
  return params.variants.map((variant) => ({
    variant,
    assignments: params.assignments.find((entry) => entry.variant === variant)?.count ?? 0,
    exposures: params.exposures.find((entry) => entry.variant === variant)?.count ?? 0,
    outcomes: params.outcomeTypes.map((type) => ({
      type,
      count:
        params.outcomes.find((entry) => entry.variant === variant && entry.type === type)?.count ??
        0,
    })),
  }));
}

async function loadCurrentSlateSummaries(): Promise<{
  totalSlates: number;
  totalCandidates: number;
  summaries: ChemistryRerankMemberSummary[];
}> {
  let slates: Array<{ data: unknown }> = [];
  try {
    slates = await prisma.matchSlate.findMany({
      select: { data: true },
      orderBy: { generatedAt: 'desc' },
    });
  } catch (error) {
    if (!isMissingMatchSlateTableError(error)) {
      throw error;
    }
    return {
      totalSlates: 0,
      totalCandidates: 0,
      summaries: [],
    };
  }

  let totalCandidates = 0;
  const summaries: ChemistryRerankMemberSummary[] = [];
  for (const slate of slates) {
    const items = parseMatchSlatePayload(slate.data);
    totalCandidates += items.length;
    for (const item of items) {
      const summary = parseChemistryRerankMemberSummary(item.chemistryRerank);
      if (summary) {
        summaries.push(summary);
      }
    }
  }

  return {
    totalSlates: slates.length,
    totalCandidates,
    summaries,
  };
}

export async function buildChemistryRerankEvaluation(): Promise<ChemistryRerankEvaluation> {
  const definition = getJourneyExperimentDefinition(CHEMISTRY_RERANK_EXPERIMENT_KEY);
  const [experiment, slateData] = await Promise.all([
    prisma.experiment.findUnique({
      where: { key: CHEMISTRY_RERANK_EXPERIMENT_KEY },
    }),
    loadCurrentSlateSummaries(),
  ]);

  const [assignmentCounts, exposureCounts, outcomeCounts] = experiment
    ? await Promise.all([
        prisma.experimentAssignment.groupBy({
          by: ['variant'],
          where: { experimentId: experiment.id },
          _count: { _all: true },
        }),
        prisma.experimentExposure.groupBy({
          by: ['variant'],
          where: { experimentId: experiment.id },
          _count: { _all: true },
        }),
        prisma.experimentOutcome.groupBy({
          by: ['variant', 'type'],
          where: { experimentId: experiment.id },
          _count: { _all: true },
        }),
      ])
    : [[], [], []];

  return {
    key: CHEMISTRY_RERANK_EXPERIMENT_KEY,
    featureEnabled: chemistryV2MatchRankingEnabled(),
    experiment: experiment
      ? {
          id: experiment.id,
          key: experiment.key,
          active: experiment.active,
          startAt: experiment.startAt?.toISOString() ?? null,
          endAt: experiment.endAt?.toISOString() ?? null,
          variants: [...definition.variants],
        }
      : null,
    tuning: resolveChemistryRerankTuning(),
    slateSummary: summarizeChemistryRerankSlateSamples(slateData),
    variants: summarizeChemistryRerankVariants({
      variants: definition.variants,
      assignments: assignmentCounts.map((entry) => ({
        variant: entry.variant,
        count: entry._count._all,
      })),
      exposures: exposureCounts.map((entry) => ({
        variant: entry.variant,
        count: entry._count._all,
      })),
      outcomes: outcomeCounts.map((entry) => ({
        variant: entry.variant,
        type: entry.type,
        count: entry._count._all,
      })),
      outcomeTypes: definition.outcomeTypes,
    }),
  };
}
