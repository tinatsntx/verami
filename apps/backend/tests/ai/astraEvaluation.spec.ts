import { describe, expect, it } from 'vitest';
import {
  assessRun,
  digest,
  observationStatus,
  OPERATIONS,
  preferenceInterval,
  type PairKey,
  type Review,
  type Trace,
} from '../../../../scripts/astra/gates';
import { fixture, SCENARIOS } from '../../../../scripts/astra/fixtures';

function completedRun() {
  const traces: Trace[] = [],
    keys: PairKey[] = [];
  for (let scenario = 0; scenario < 20; scenario++)
    for (const repeat of [1, 2]) {
      const id = `${scenario}-${repeat}`;
      keys.push({ id, scenario, repeat, a: 'baseline', b: 'astra' });
      for (const arm of ['baseline', 'astra'] as const) {
        const model = arm === 'astra' ? 'gpt-6-astra' : 'gpt-5.2';
        traces.push({
          operation: 'dashboard_concierge',
          scenario,
          repeat,
          arm,
          model,
          validated: true,
          latencyMs: 100,
          output: 'synthetic',
          reason: null,
          attempts: [
            {
              invocationId: `${id}-${arm}`,
              attempt: 1,
              model,
              responseId: null,
              serviceTier: 'default',
              outcome: 'completed',
              reason: null,
              latencyMs: 100,
              usage: {
                inputTokens: arm === 'astra' ? 500 : 1000,
                outputTokens: arm === 'astra' ? 100 : 1000,
                cachedTokens: 0,
                cacheWriteTokens: 0,
                reasoningTokens: 0,
              },
            },
          ],
        });
      }
    }
  const review: Review = {
    runDigest: digest({ traces, keys }),
    reviewer: 'Tina',
    reviewedAt: '2026-09-10T12:00:00Z',
    pairs: keys.map((key) => ({
      id: key.id,
      choice: key.scenario < 12 ? 'B' : 'tie',
      critical: false,
      notes: 'synthetic test rating',
    })),
  };
  return { traces, keys, review };
}
describe('Astra qualification gates', () => {
  it('requires all forty human comparisons even when automatic metrics pass', () => {
    const { traces, keys, review } = completedRun();
    expect(assessRun(traces, keys, review).status).toBe('QUALIFIED');
    review.reviewedAt = null;
    expect(assessRun(traces, keys, review).holds).toContain('HUMAN_REVIEW_REQUIRED');
  });
  it('rejects stale reviews, duplicated pairs, and missing comparisons', () => {
    const { traces, keys, review } = completedRun();
    traces[0].output = 'changed';
    expect(assessRun(traces, keys, review).holds).toContain('HUMAN_REVIEW_REQUIRED');
    review.runDigest = digest({ traces, keys });
    review.pairs[1] = review.pairs[0];
    expect(assessRun(traces, keys, review).holds).toContain('HUMAN_REVIEW_REQUIRED');
  });
  it('holds partial runs even when every completed output succeeds', () => {
    const { traces, keys, review } = completedRun();
    expect(assessRun(traces.slice(0, 20), keys, review).holds).toContain(
      'INCOMPLETE_OR_INVALID_RUN',
    );
  });
  it('counts retry spend and leaves unreported failed-attempt usage unknown', () => {
    const { traces, keys, review } = completedRun();
    const row = traces.find((t) => t.arm === 'astra')!;
    row.attempts = [
      { ...row.attempts[0], outcome: 'failed', usage: null },
      { ...row.attempts[0], attempt: 2 },
    ];
    review.runDigest = digest({ traces, keys });
    const result = assessRun(traces, keys, review);
    expect(result.holds).toContain('COST_UNKNOWN');
    expect(result.astra.knownSubtotalUsd).toBeGreaterThan(0);
    expect(result.astra.totalUsd).toBeNull();
  });
  it('rejects over-budget tokens, safety findings, latency regressions, and insufficient wins', () => {
    const { traces, keys, review } = completedRun();
    for (const row of traces.filter((t) => t.arm === 'astra')) {
      row.attempts[0].usage!.outputTokens = 1000;
      row.latencyMs = 6000;
    }
    review.runDigest = digest({ traces, keys });
    review.pairs[0].choice = 'tie';
    review.pairs[1].critical = true;
    expect(assessRun(traces, keys, review).holds).toEqual(
      expect.arrayContaining([
        'COST_ABOVE_2X',
        'ASTRA_LATENCY',
        'CRITICAL_REVIEW_FINDING',
        'PREFERENCE_BELOW_24_OF_40',
      ]),
    );
  });
  it('covers ten operations and twenty distinct profile inputs', () => {
    expect(Object.keys(OPERATIONS)).toHaveLength(10);
    expect(new Set(SCENARIOS.map((_, i) => JSON.stringify(fixture(i).interests))).size).toBe(20);
    const interval = preferenceInterval([...Array(10).fill(1), ...Array(10).fill(0)]);
    expect(interval[0]).toBeLessThan(0.4);
    expect(interval[1]).toBeGreaterThan(0.6);
  });
});
describe('independent observation windows', () => {
  const start = {
    startedAt: '2026-09-01T00:00:00Z',
    now: '2026-09-08T00:00:00Z',
    completedCalls: 49,
    safetyBreach: false,
    measurableGateBreach: false,
  };
  it('holds low traffic at seven days while another workload can verify', () => {
    expect(observationStatus(start)).toBe('HOLD_INSUFFICIENT_TRAFFIC');
    expect(observationStatus({ ...start, completedCalls: 50 })).toBe('VERIFIED');
  });
  it('requires a full day and rolls back immediately on a measured breach', () => {
    expect(observationStatus({ ...start, now: '2026-09-01T01:00:00Z', completedCalls: 100 })).toBe(
      'OBSERVING',
    );
    expect(observationStatus({ ...start, safetyBreach: true })).toBe('ROLLBACK');
    expect(() => observationStatus({ ...start, completedCalls: -1 })).toThrow(
      'Invalid observation evidence',
    );
  });
});
