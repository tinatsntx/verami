import { describe, expect, it } from 'vitest';

import {
  buildChemistryRerankDecision,
  buildChemistryRerankMemberSummary,
  parseChemistryRerankSummariesFromMatchSlate,
  type ChemistryRerankTruth,
} from './chemistryRerank';

function createConsent() {
  return {
    enabled: true,
    version: 'v2' as const,
    capturedAt: '2026-04-20T00:00:00.000Z',
    bodyConsentAt: null,
    modules: {
      visualAttraction: true,
      styleTrendFit: true,
      premiumPolishCues: true,
      bodyPresentation: false,
    },
    selectedPhotoIds: ['photo-1'],
  };
}

function createInsights(overrides: Record<string, unknown> = {}) {
  return {
    version: 'v2' as const,
    provider: 'test-provider',
    generatedAt: '2026-04-20T00:00:00.000Z',
    selectedPhotoIds: ['photo-1'],
    confidence: 0.91,
    authenticity: {
      suspectedHeavyFiltering: false,
    },
    visualAttraction: {
      warmth: 86,
      grooming: 84,
      expressiveness: 88,
      cameraPresence: 82,
      notes: ['clear_primary_face', 'warm_expression'],
    },
    styleTrendFit: {
      aesthetics: ['clean_minimal', 'tailored'],
      trendForwardScore: 84,
      polishScore: 87,
      venueSignals: ['coffee_casual', 'date_night'],
    },
    premiumPolishCues: {
      premiumCueLevel: 'medium' as const,
      notes: ['elevated_presentation'],
    },
    bodyPresentation: {
      enabled: false,
      visible: false,
      vibeTags: [],
    },
    exclusions: [
      'no_sensitive_traits',
      'no_ethnicity_inference',
      'no_exact_price_estimation',
      'no_public_hotness_score',
    ],
    ...overrides,
  };
}

function createTruth(overrides: Partial<ChemistryRerankTruth> = {}): ChemistryRerankTruth {
  return {
    chemistryStatus: 'ready',
    chemistryUpdatedAt: new Date('2026-04-20T00:00:00.000Z'),
    chemistryConsentJson: createConsent(),
    chemistryInsightsJson: createInsights(),
    ...overrides,
  };
}

describe('chemistryRerank', () => {
  it('applies a bounded assist when both members are opted in and confidence is high', () => {
    const decision = buildChemistryRerankDecision({
      featureEnabled: true,
      experimentVariant: 'assist',
      viewer: createTruth(),
      candidate: createTruth(),
      baselineRank: 1,
      baselineScore: 97,
      topScore: 100,
      now: new Date('2026-04-20T12:00:00.000Z'),
    });

    expect(decision).toMatchObject({
      eligible: true,
      applied: true,
      state: 'applied',
      reason: 'applied',
      confidenceBucket: 'high',
      boostBand: 'medium',
    });
    expect(decision.boost).toBeGreaterThan(0);
  });

  it('keeps baseline order in the control variant and surfaces a member-safe control reason', () => {
    const decision = buildChemistryRerankDecision({
      featureEnabled: true,
      experimentVariant: 'control',
      viewer: createTruth(),
      candidate: createTruth(),
      baselineRank: 0,
      baselineScore: 100,
      topScore: 100,
      now: new Date('2026-04-20T12:00:00.000Z'),
    });

    expect(decision).toMatchObject({
      eligible: true,
      applied: false,
      state: 'suppressed',
      reason: 'control_variant',
      boostBand: 'none',
    });
    expect(buildChemistryRerankMemberSummary(decision)).toEqual({
      eligible: true,
      applied: false,
      state: 'eligible',
      reason: 'control',
      confidenceBucket: null,
      boostBand: 'none',
    });
  });

  it('falls back to an inactive member-safe state when chemistry truth is stale', () => {
    const decision = buildChemistryRerankDecision({
      featureEnabled: true,
      experimentVariant: 'assist',
      viewer: createTruth({
        chemistryUpdatedAt: new Date('2026-01-01T00:00:00.000Z'),
        chemistryInsightsJson: createInsights({ generatedAt: '2026-01-01T00:00:00.000Z' }),
      }),
      candidate: createTruth({
        chemistryUpdatedAt: new Date('2026-01-01T00:00:00.000Z'),
        chemistryInsightsJson: createInsights({ generatedAt: '2026-01-01T00:00:00.000Z' }),
      }),
      baselineRank: 0,
      baselineScore: 100,
      topScore: 100,
      now: new Date('2026-04-20T12:00:00.000Z'),
    });

    expect(decision).toMatchObject({
      eligible: false,
      applied: false,
      state: 'ineligible',
      reason: 'stale',
      confidenceBucket: 'high',
      boostBand: 'none',
    });
    expect(buildChemistryRerankMemberSummary(decision)).toEqual({
      eligible: false,
      applied: false,
      state: 'inactive',
      reason: 'not_available',
      confidenceBucket: null,
      boostBand: 'none',
    });
  });

  it('parses only the safe chemistry rerank summaries from a cached match slate', () => {
    const summaries = parseChemistryRerankSummariesFromMatchSlate({
      ok: true,
      items: [
        {
          id: 'candidate-1',
          chemistryRerank: {
            eligible: true,
            applied: true,
            state: 'applied',
            reason: 'applied',
            confidenceBucket: 'high',
            boostBand: 'small',
          },
        },
        {
          id: 'candidate-2',
          chemistryRerank: {
            eligible: true,
            applied: false,
            state: 'eligible',
            reason: 'control',
            confidenceBucket: null,
            boostBand: 'none',
          },
        },
        {
          id: 'candidate-3',
          chemistryRerank: {
            eligible: true,
            applied: true,
            state: 'applied',
            reason: 'not_a_real_reason',
            confidenceBucket: 'high',
            boostBand: 'small',
          },
        },
      ],
    });

    expect(summaries.size).toBe(2);
    expect(summaries.get('candidate-1')).toEqual({
      eligible: true,
      applied: true,
      state: 'applied',
      reason: 'applied',
      confidenceBucket: 'high',
      boostBand: 'small',
    });
    expect(summaries.get('candidate-2')).toEqual({
      eligible: true,
      applied: false,
      state: 'eligible',
      reason: 'control',
      confidenceBucket: null,
      boostBand: 'none',
    });
    expect(summaries.has('candidate-3')).toBe(false);
  });
});
