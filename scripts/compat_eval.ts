import fs from 'fs';
import path from 'path';
import { performance } from 'perf_hooks';
import {
  computeCompatibilityScore,
  evaluateCompatibilityWithReceipt,
} from '../packages/conversational-profiler/src/matching';
import type {
  CompatibilityLabel,
  VeramiIntake,
} from '../packages/conversational-profiler/src/matching';
import {
  estimateOpenAIWorkflowCost,
  OPENAI_PRICE_DATE,
} from '../packages/conversational-profiler/src/openaiCost';

type EvalCase = {
  id: string;
  input: { userA: VeramiIntake; userB: VeramiIntake };
  gold: { label: CompatibilityLabel };
};

async function run() {
  const mode = (process.env.COMPAT_MATCHER_MODE || 'baseline').toLowerCase();
  if (!['baseline', 'llm', 'hybrid'].includes(mode)) throw new Error('Invalid matcher mode');
  if (mode !== 'baseline' && !process.env.OPENAI_API_KEY?.trim())
    throw new Error('LLM evaluation requires OPENAI_API_KEY');
  const root = process.cwd();
  const cases: EvalCase[] = JSON.parse(
    fs.readFileSync(path.join(root, 'tools/evals/eval-set.compat.json'), 'utf8'),
  );
  if (!cases.length) throw new Error('Empty evaluation set');
  const traces = [];
  for (const entry of cases) {
    const start = performance.now();
    const baseline = computeCompatibilityScore(entry.input.userA, entry.input.userB);
    const evaluation =
      mode === 'baseline'
        ? null
        : await evaluateCompatibilityWithReceipt({
            a: entry.input.userA,
            b: entry.input.userB,
            baseline,
          });
    const result = evaluation?.result ?? baseline;
    const providerSuccess = evaluation ? evaluation.source === 'model' : null;
    const labelMatch = result.label === entry.gold.label;
    traces.push({
      run_id: `${entry.id}-${Date.now()}`,
      feature: 'intake_compatibility',
      fixture_id: entry.id,
      model: evaluation?.receipt?.model ?? evaluation?.model ?? 'deterministic-baseline',
      source: evaluation?.source ?? 'baseline',
      fallback_reason: evaluation?.reason ?? null,
      output: { label: result.label },
      expected_label: entry.gold.label,
      timing_ms: { ttfb: null, e2e: performance.now() - start },
      attempts: evaluation?.receipt?.attempts ?? (evaluation ? null : 0),
      usage: evaluation?.receipt?.usage ?? null,
      estimated_cost_usd: evaluation ? estimateOpenAIWorkflowCost(evaluation.receipt) : 0,
      pricing_date: OPENAI_PRICE_DATE,
      safety: { assessed: false },
      labels: {
        provider_success: providerSuccess,
        label_match: labelMatch,
        success: labelMatch && providerSuccess !== false,
      },
    });
    console.log(
      `[${labelMatch && providerSuccess !== false ? 'OK' : 'X'}] ${entry.id} expected=${entry.gold.label} got=${result.label} source=${evaluation?.source ?? 'baseline'}`,
    );
  }
  // Nearest-rank p95: for a small set this deliberately includes the slowest sample.
  const durations = traces.map((trace) => trace.timing_ms.e2e).sort((a, b) => a - b);
  const p95 = durations[Math.ceil(durations.length * 0.95) - 1];
  const successRate = traces.filter((trace) => trace.labels.success).length / cases.length;
  const providerRate =
    mode === 'baseline'
      ? null
      : traces.filter((trace) => trace.labels.provider_success).length / cases.length;
  const knownCosts = traces
    .map((trace) => trace.estimated_cost_usd)
    .filter((cost): cost is number => cost !== null);
  const summary = {
    samples: cases.length,
    success_rate: successRate,
    provider_success_rate: providerRate,
    fallback_rate: providerRate === null ? null : 1 - providerRate,
    p95_e2e_ms: p95,
    estimated_cost_usd:
      knownCosts.length === cases.length ? knownCosts.reduce((a, b) => a + b, 0) : null,
    unknown_cost_workflows: cases.length - knownCosts.length,
    release_ready: false, // Historical label fixtures are not a safety/quality release qualification.
  };
  console.log(JSON.stringify(summary));
  // Never write input profiles, full model responses, raw errors or invented zero costs.
  fs.writeFileSync(
    path.join(root, 'runs.compat.jsonl'),
    traces.map((trace) => JSON.stringify(trace)).join('\n') + '\n',
  );
  if (successRate < 0.9 || p95 > 5000 || (providerRate !== null && providerRate < 0.95)) {
    console.error(
      'Evaluation gate failed (success >= 0.90, provider success >= 0.95, p95 <= 5000ms).',
    );
    process.exitCode = 1;
  }
}

run().catch(() => {
  console.error(
    'Compatibility evaluation failed before completion; check configuration and sanitized workflow telemetry.',
  );
  process.exitCode = 1;
});
