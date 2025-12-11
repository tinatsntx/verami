import fs from "fs";
import path from "path";
import { performance } from "perf_hooks";
import {
  computeCompatibilityScore,
  evaluateCompatibilityWithLLM
} from "../packages/conversational-profiler/src/matching";
import type {
  CompatibilityLabel,
  VeramiIntake,
  CompatibilityResult
} from "../packages/conversational-profiler/src/matching";

type EvalCase = {
  id: string;
  input: {
    userA: VeramiIntake;
    userB: VeramiIntake;
    baseline?: unknown;
  };
  gold: { label: CompatibilityLabel };
  note?: string;
};

type Trace = {
  run_id: string;
  feature: string;
  model: string;
  inputs: unknown;
  tool_calls: unknown[];
  output: Record<string, unknown>;
  timing_ms: { ttfb: number; e2e: number };
  cost_usd: Record<string, unknown>;
  safety: { flagged: boolean; categories: string[] };
  labels: { success: boolean; reason: string };
  build?: string;
};

const root = path.resolve(process.cwd());
const evalSetPath = path.join(root, "tools/evals/eval-set.compat.json");
const outputPath = path.join(root, "runs.compat.jsonl");
const matcherMode = (process.env.COMPAT_MATCHER_MODE || "baseline").toLowerCase();

const cases: EvalCase[] = JSON.parse(fs.readFileSync(evalSetPath, "utf8"));

function p95(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor(0.95 * (sorted.length - 1)));
  return sorted[idx];
}

async function run() {
  const traces: Trace[] = [];
  let passed = 0;
  const durations: number[] = [];

  for (const entry of cases) {
    const start = performance.now();
    const baseline = computeCompatibilityScore(entry.input.userA, entry.input.userB);
    let result: CompatibilityResult = baseline;
    const toolCalls: { name: string; ok: boolean; latency_ms: number; retries: number; error?: string }[] =
      [];

    if (matcherMode === "llm" || matcherMode === "hybrid") {
      const llmStart = performance.now();
      try {
        result = await evaluateCompatibilityWithLLM({
          a: entry.input.userA,
          b: entry.input.userB,
          baseline
        });
        toolCalls.push({
          name: "openai.chat.completions",
          ok: true,
          latency_ms: performance.now() - llmStart,
          retries: 0
        });
      } catch (error) {
        result = baseline;
        toolCalls.push({
          name: "openai.chat.completions",
          ok: false,
          latency_ms: performance.now() - llmStart,
          retries: 0,
          error: (error as Error).message
        });
      }
    }

    const elapsed = performance.now() - start;
    durations.push(elapsed);

    const ok = result.label === entry.gold.label;
    if (ok) passed += 1;
    const runId = `${entry.id}-${Date.now()}`;

    traces.push({
      run_id: runId,
      feature: "intake_compatibility",
      model: matcherMode === "baseline" ? "deterministic-baseline" : "llm",
      inputs: entry.input,
      tool_calls: toolCalls,
      output: {
        label: result.label,
        score: result.score,
        summary: result.summary,
        reasonsPositive: result.reasonsPositive,
        reasonsNegative: result.reasonsNegative,
        hardBlockers: result.hardBlockers,
        suggestedConversationTopics: result.suggestedConversationTopics,
        riskFlags: result.riskFlags
      },
      timing_ms: { ttfb: elapsed, e2e: elapsed },
      cost_usd: { prompt: 0, completion: 0, tools: 0 },
      safety: { flagged: false, categories: [] },
      labels: { success: ok, reason: ok ? "exact_match" : "label_mismatch" }
    });

    const marker = ok ? "[OK]" : "[X]";
    console.log(
      `${marker} ${entry.id} expected=${entry.gold.label} got=${result.label}${
        entry.note ? ` (${entry.note})` : ""
      }`
    );
  }

  const successRate = passed / cases.length;
  const p95Ms = p95(durations);
  const summaryLine = `success_rate=${successRate.toFixed(2)} p95_e2e_ms=${p95Ms.toFixed(1)}`;
  console.log(summaryLine);

  fs.writeFileSync(outputPath, traces.map((t) => JSON.stringify(t)).join("\n"));

  // SLOs
  const sloSuccess = successRate >= 0.9;
  const sloLatency = p95Ms <= 5000;

  if (!sloSuccess || !sloLatency) {
    console.error(`SLO failed: success>=0.90? ${sloSuccess}, p95<=5000ms? ${sloLatency}`);
    process.exit(1);
  }
}

run();
