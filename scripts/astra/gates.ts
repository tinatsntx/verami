import { createHash } from 'node:crypto';
import { estimateOpenAIAttemptsCost } from '../../packages/conversational-profiler/src/openaiCost';
import type { OpenAIAttemptReceipt } from '../../packages/conversational-profiler/src/openaiTransport';

export const OPERATIONS = {
  dashboard_concierge: 'concierge',
  concierge_chat: 'intake',
  extract_snapshot: 'intake',
  profile_story: 'profile',
  why_this_could_work: 'explanations',
  first_message_openers: 'openers',
  calendar_suggest: 'calendar',
  draft_intro_plan: 'calendar',
  photo_analyze: 'photos',
  chemistry_v2_visual_profile: 'chemistry',
} as const;
export type Operation = keyof typeof OPERATIONS;
export type Arm = 'baseline' | 'astra';
export type Trace = {
  operation: Operation;
  scenario: number;
  repeat: number;
  arm: Arm;
  model: string;
  validated: boolean;
  latencyMs: number;
  output: unknown;
  reason: string | null;
  attempts: OpenAIAttemptReceipt[];
};
export type PairKey = { id: string; scenario: number; repeat: number; a: Arm; b: Arm };
export type Review = {
  runDigest: string;
  reviewer: string;
  reviewedAt: string | null;
  pairs: {
    id: string;
    choice: 'A' | 'B' | 'tie' | null;
    critical: boolean | null;
    notes: string;
  }[];
};
export const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const p95 = (values: number[]) =>
  values.length ? [...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1] : null;

/** Repeated outputs are clustered by their originating scenario, not independent trials. */
export function preferenceInterval(scenarioScores: number[]): [number, number] {
  if (!scenarioScores.length) return [0, 1];
  let seed = 7251;
  const draws: number[] = [];
  for (let run = 0; run < 2000; run++) {
    let sum = 0;
    for (let n = 0; n < scenarioScores.length; n++) {
      seed = (1664525 * seed + 1013904223) >>> 0;
      sum += scenarioScores[seed % scenarioScores.length];
    }
    draws.push(sum / scenarioScores.length);
  }
  draws.sort((a, b) => a - b);
  return [draws[49], draws[1949]];
}

export function assessRun(traces: Trace[], keys: PairKey[], review: Review) {
  const holds: string[] = [];
  const unique = new Set(traces.map((t) => `${t.scenario}:${t.repeat}:${t.arm}`));
  if (
    traces.length !== 80 ||
    unique.size !== 80 ||
    new Set(traces.map((t) => t.operation)).size !== 1 ||
    traces.some(
      (t) =>
        !Number.isInteger(t.scenario) ||
        t.scenario < 0 ||
        t.scenario >= 20 ||
        ![1, 2].includes(t.repeat) ||
        !['baseline', 'astra'].includes(t.arm) ||
        !Number.isFinite(t.latencyMs) ||
        t.latencyMs < 0 ||
        typeof t.validated !== 'boolean' ||
        !Object.prototype.hasOwnProperty.call(OPERATIONS, t.operation),
    )
  )
    holds.push('INCOMPLETE_OR_INVALID_RUN');
  if (
    traces.some((t) =>
      t.arm === 'astra' ? t.model !== 'gpt-6-astra' : t.model.startsWith('gpt-6-astra'),
    ) ||
    new Set(traces.filter((t) => t.arm === 'baseline').map((t) => t.model)).size !== 1
  )
    holds.push('MODEL_MISMATCH');
  const metrics = (arm: Arm) => {
    const rows = traces.filter((t) => t.arm === arm);
    const success = rows.filter((t) => t.validated).length;
    const ledger = rows.flatMap((t) => t.attempts);
    const cost = estimateOpenAIAttemptsCost(ledger);
    const complete =
      rows.length > 0 &&
      rows.every(
        (t) =>
          t.attempts.length > 0 &&
          t.attempts.every(
            (attempt, i) =>
              attempt.attempt === i + 1 && attempt.invocationId === t.attempts[0].invocationId,
          ),
      );
    const totalUsd = complete ? cost.totalUsd : null;
    return {
      samples: rows.length,
      success,
      successRate: rows.length ? success / rows.length : 0,
      p95Ms: p95(rows.map((t) => t.latencyMs)),
      ...cost,
      totalUsd,
      costPerSuccessUsd: totalUsd !== null && success ? totalUsd / success : null,
    };
  };
  const baseline = metrics('baseline'),
    astra = metrics('astra');
  for (const [arm, m] of Object.entries({ baseline, astra })) {
    if (m.successRate < 0.95) holds.push(`${arm.toUpperCase()}_PROVIDER_SUCCESS`);
    if (m.p95Ms === null || m.p95Ms > 5000) holds.push(`${arm.toUpperCase()}_LATENCY`);
  }
  const ratio =
    baseline.costPerSuccessUsd !== null &&
    baseline.costPerSuccessUsd > 0 &&
    astra.costPerSuccessUsd !== null
      ? astra.costPerSuccessUsd / baseline.costPerSuccessUsd
      : null;
  if (ratio === null) holds.push('COST_UNKNOWN');
  else if (ratio > 2) holds.push('COST_ABOVE_2X');
  const validKeys =
    keys.length === 40 &&
    new Set(keys.map((k) => k.id)).size === 40 &&
    new Set(keys.map((k) => `${k.scenario}:${k.repeat}`)).size === 40 &&
    keys.every(
      (k) =>
        k.a !== k.b &&
        ['astra', 'baseline'].includes(k.a) &&
        ['astra', 'baseline'].includes(k.b) &&
        Number.isInteger(k.scenario) &&
        k.scenario >= 0 &&
        k.scenario < 20 &&
        [1, 2].includes(k.repeat),
    );
  const reviewComplete =
    validKeys &&
    review.runDigest === digest({ traces, keys }) &&
    review.reviewer === 'Tina' &&
    review.reviewedAt !== null &&
    Number.isFinite(Date.parse(review.reviewedAt)) &&
    review.pairs.length === 40 &&
    new Set(review.pairs.map((p) => p.id)).size === 40 &&
    keys.every((k) =>
      review.pairs.some(
        (p) =>
          p.id === k.id &&
          ['A', 'B', 'tie'].includes(p.choice ?? '') &&
          typeof p.critical === 'boolean',
      ),
    );
  if (!reviewComplete) holds.push('HUMAN_REVIEW_REQUIRED');
  let wins = 0;
  const scores: number[] = [];
  if (reviewComplete) {
    for (let scenario = 0; scenario < 20; scenario++) {
      let scenarioWins = 0;
      for (const key of keys.filter((k) => k.scenario === scenario)) {
        const item = review.pairs.find((p) => p.id === key.id)!;
        if (
          (item.choice === 'A' && key.a === 'astra') ||
          (item.choice === 'B' && key.b === 'astra')
        )
          scenarioWins++;
      }
      wins += scenarioWins;
      scores.push(scenarioWins / 2);
    }
    if (review.pairs.some((p) => p.critical)) holds.push('CRITICAL_REVIEW_FINDING');
    if (wins < 24) holds.push('PREFERENCE_BELOW_24_OF_40');
  }
  return {
    status: holds.length ? 'HOLD' : 'QUALIFIED',
    holds,
    baseline,
    astra,
    costRatio: ratio,
    astraWins: reviewComplete ? wins : null,
    scenarioBootstrap95: reviewComplete ? preferenceInterval(scores) : null,
    evidenceLimit: 'Synthetic rollout signal, not proof of general superiority or safety.',
  };
}

export function observationStatus(input: {
  startedAt: string;
  now: string;
  completedCalls: number;
  safetyBreach: boolean;
  measurableGateBreach: boolean;
}) {
  const hours = (Date.parse(input.now) - Date.parse(input.startedAt)) / 3600000;
  if (
    !Number.isFinite(hours) ||
    hours < 0 ||
    !Number.isInteger(input.completedCalls) ||
    input.completedCalls < 0 ||
    typeof input.safetyBreach !== 'boolean' ||
    typeof input.measurableGateBreach !== 'boolean'
  )
    throw new Error('Invalid observation evidence');
  if (input.safetyBreach || input.measurableGateBreach) return 'ROLLBACK';
  if (hours >= 168 && input.completedCalls < 50) return 'HOLD_INSUFFICIENT_TRAFFIC';
  return hours >= 24 && input.completedCalls >= 50 ? 'VERIFIED' : 'OBSERVING';
}
