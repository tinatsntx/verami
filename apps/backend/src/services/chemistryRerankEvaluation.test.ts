import { describe, expect, it } from 'vitest';

import {
  summarizeChemistryRerankSlateSamples,
  summarizeChemistryRerankVariants,
} from './chemistryRerankEvaluation';
import type { ChemistryRerankMemberSummary } from './chemistryRerank';

function createSummary(
  overrides: Partial<ChemistryRerankMemberSummary> = {},
): ChemistryRerankMemberSummary {
  return {
    eligible: false,
    applied: false,
    state: 'inactive',
    reason: 'not_available',
    confidenceBucket: null,
    boostBand: 'none',
    ...overrides,
  };
}

describe('chemistryRerankEvaluation', () => {
  it('summarizes slate samples with bounded safe chemistry breakdowns', () => {
    const summary = summarizeChemistryRerankSlateSamples({
      totalSlates: 3,
      totalCandidates: 6,
      summaries: [
        createSummary({
          eligible: true,
          applied: true,
          state: 'applied',
          reason: 'applied',
          confidenceBucket: 'high',
          boostBand: 'medium',
        }),
        createSummary({
          eligible: true,
          applied: false,
          state: 'eligible',
          reason: 'control',
        }),
        createSummary({
          eligible: true,
          applied: false,
          state: 'eligible',
          reason: 'outside_window',
        }),
        createSummary({
          reason: 'low_signal',
        }),
        createSummary({
          reason: 'feature_disabled',
        }),
      ],
    });

    expect(summary).toMatchObject({
      totalSlates: 3,
      totalCandidates: 6,
      summarizedCandidates: 5,
      missingCandidateSummaries: 1,
      eligible: 3,
      applied: 1,
      suppressed: 2,
      inactive: 2,
      applicationRateWithinEligible: 33.33,
    });
    expect(summary.reasons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'applied', count: 1 }),
        expect.objectContaining({ key: 'control', count: 1 }),
        expect.objectContaining({ key: 'outside_window', count: 1 }),
        expect.objectContaining({ key: 'low_signal', count: 1 }),
        expect.objectContaining({ key: 'feature_disabled', count: 1 }),
      ]),
    );
    expect(summary.confidenceBuckets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'high', count: 1 }),
        expect.objectContaining({ key: 'not_surfaced', count: 4 }),
      ]),
    );
    expect(summary.boostBands).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'medium', count: 1 }),
        expect.objectContaining({ key: 'none', count: 4 }),
      ]),
    );
  });

  it('summarizes per-variant exposures and downstream chemistry outcomes', () => {
    const variants = summarizeChemistryRerankVariants({
      variants: ['control', 'assist'],
      assignments: [
        { variant: 'control', count: 9 },
        { variant: 'assist', count: 11 },
      ],
      exposures: [
        { variant: 'control', count: 7 },
        { variant: 'assist', count: 8 },
      ],
      outcomes: [
        { variant: 'assist', type: 'chemistry_rerank.applied', count: 3 },
        { variant: 'assist', type: 'chemistry_rerank.chat_started', count: 2 },
        { variant: 'assist', type: 'chemistry_rerank.plan_confirmed', count: 1 },
      ],
      outcomeTypes: [
        'chemistry_rerank.applied',
        'chemistry_rerank.chat_started',
        'chemistry_rerank.plan_confirmed',
      ],
    });

    expect(variants).toEqual([
      {
        variant: 'control',
        assignments: 9,
        exposures: 7,
        outcomes: [
          { type: 'chemistry_rerank.applied', count: 0 },
          { type: 'chemistry_rerank.chat_started', count: 0 },
          { type: 'chemistry_rerank.plan_confirmed', count: 0 },
        ],
      },
      {
        variant: 'assist',
        assignments: 11,
        exposures: 8,
        outcomes: [
          { type: 'chemistry_rerank.applied', count: 3 },
          { type: 'chemistry_rerank.chat_started', count: 2 },
          { type: 'chemistry_rerank.plan_confirmed', count: 1 },
        ],
      },
    ]);
  });
});
