import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import {
  OPERATIONS,
  assessRun,
  digest,
  observationStatus,
  type Operation,
  type Trace,
  type PairKey,
  type Review,
} from './astra/gates';
import { FIXTURE_VERSION, SCENARIOS, fixture, syntheticImageSvg } from './astra/fixtures';
import { OPENAI_PRICE_DATE } from '../packages/conversational-profiler/src/openaiCost';
import type { OpenAIAttemptReceipt } from '../packages/conversational-profiler/src/openaiTransport';

const root = path.resolve('test-results/astra');
const { values } = parseArgs({
  options: {
    prepare: { type: 'boolean' },
    live: { type: 'boolean' },
    report: { type: 'boolean' },
    observe: { type: 'string' },
    operation: { type: 'string' },
    'baseline-model': { type: 'string' },
    'provider-access-confirmed': { type: 'boolean' },
    run: { type: 'string' },
    'max-invocations': { type: 'string' },
  },
});
const write = (file: string, value: unknown) =>
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
function runPath() {
  if (!values.run || !/^[a-zA-Z0-9_-]+$/.test(values.run))
    throw new Error('Provide --run with a run directory name from test-results/astra');
  return path.join(root, values.run);
}
function visibleOutput(output: unknown): unknown {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return output;
  return Object.fromEntries(
    Object.entries(output).filter(
      ([key]) =>
        !['source', 'fallbackReason', 'latencyMs', 'provider', 'generatedAt', 'model'].includes(
          key,
        ),
    ),
  );
}

async function prepare() {
  fs.mkdirSync(root, { recursive: true });
  const imageDir = path.join(root, 'images');
  fs.mkdirSync(imageDir, { recursive: true });
  const requireBackend = createRequire(path.resolve('apps/backend/package.json'));
  const sharp = requireBackend('sharp');
  const images = [];
  for (let index = 0; index < 20; index++) {
    let renderer = sharp(Buffer.from(syntheticImageSvg(index)));
    if (index === 17) renderer = renderer.blur(6);
    if (index === 18) renderer = renderer.modulate({ brightness: 0.3 });
    const bytes = await renderer.png().toBuffer();
    const file = `scenario-${index + 1}.png`;
    fs.writeFileSync(path.join(imageDir, file), bytes);
    images.push({ file, digest: digest(bytes.toString('base64')) });
  }
  write(path.join(root, 'manifest.json'), {
    fixtureVersion: FIXTURE_VERSION,
    pricingDate: OPENAI_PRICE_DATE,
    reviewer: 'Tina',
    operations: OPERATIONS,
    scenarios: SCENARIOS.map((_, i) => fixture(i)),
    images,
    plannedPairsPerOperation: 40,
    plannedInvocationsPerOperation: 80,
    maximumProviderAttemptsPerOperation: 240,
    totalPlannedPairs: 400,
    candidate: 'gpt-6-astra',
    costMultiplierLimit: 2,
    status: 'PREPARED_NOT_EVALUATED',
    providerAccess: 'OWNER_CONFIRMATION_REQUIRED',
    visionLimit:
      'Artificial illustrations test plumbing and constrained visual attributes; they do not establish quality on member photographs.',
  });
  console.log(
    'Prepared 20 synthetic scenarios and images for each of 10 operations. No provider requests sent.',
  );
}

async function live() {
  if (!values['provider-access-confirmed'])
    throw new Error('Owner-restored provider access must be confirmed before paid evaluation');
  if (!process.env.OPENAI_API_KEY?.trim())
    throw new Error('Load the approved existing key into this process without printing it');
  const operation = values.operation as Operation;
  if (!Object.prototype.hasOwnProperty.call(OPERATIONS, operation))
    throw new Error('Choose one operation from the prepared manifest');
  const baseline = values['baseline-model'];
  if (!baseline || !/^gpt-[a-zA-Z0-9.-]+$/.test(baseline) || baseline.startsWith('gpt-6-astra'))
    throw new Error('Provide the verified deployed non-Astra baseline model');
  const maxInvocations = Number(values['max-invocations'] ?? 80);
  if (!Number.isInteger(maxInvocations) || maxInvocations < 1 || maxInvocations > 80)
    throw new Error('max-invocations must be 1-80; partial runs cannot qualify');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  if (
    manifest.fixtureVersion !== FIXTURE_VERSION ||
    digest(manifest.scenarios) !== digest(SCENARIOS.map((_, i) => fixture(i)))
  )
    throw new Error('Fixture manifest mismatch; prepare the current fixed set');
  const imageUrls = manifest.images.map(
    (entry: { file: string; digest: string }, index: number) => {
      if (entry.file !== `scenario-${index + 1}.png`) throw new Error('Unexpected image fixture');
      const bytes = fs.readFileSync(path.join(root, 'images', entry.file)).toString('base64');
      if (digest(bytes) !== entry.digest)
        throw new Error('Image fixture changed; prepare the fixed set again');
      return `data:image/png;base64,${bytes}`;
    },
  );
  if (imageUrls.length !== 20) throw new Error('Expected twenty image fixtures');
  const directory = path.join(root, `${operation}-${Date.now()}`);
  fs.mkdirSync(directory, { recursive: false });
  const codeSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  // No dotenv loading or database-backed route imports. Only this process is configured.
  process.env.DATABASE_URL = 'postgresql://synthetic:synthetic@127.0.0.1:1/astra_no_database';
  process.env.OPENAI_RETRY_MAX = '2';
  process.env.OPENAI_REQUEST_TIMEOUT_MS = '12000';
  process.env.OPENAI_ASTRA_REASONING_EFFORT = 'low';
  process.env.OPENAI_STARTUP_PROBE_ENABLED = 'false';
  process.env.CHEMISTRY_V2_PROVIDER = 'openai';
  const { OPENAI_WORKLOADS } = await import('../packages/conversational-profiler/src/openaiModels.js');
  const variable = OPENAI_WORKLOADS[OPERATIONS[operation]];
  process.env[variable] = baseline;
  process.env[variable.replace(/_MODEL$/, '_REASONING_EFFORT')] = 'low';
  const { runOperation } = await import('./astra/operations.js');
  const traces: Trace[] = [],
    keys: PairKey[] = [];
  let stopped: string | null = null;
  outer: for (let scenario = 0; scenario < 20; scenario++)
    for (const repeat of [1, 2]) {
      const a = randomInt(2) === 0 ? 'baseline' : 'astra',
        b = a === 'baseline' ? 'astra' : 'baseline';
      const key: PairKey = { id: randomUUID(), scenario, repeat, a, b };
      keys.push(key);
      for (const arm of [a, b] as const) {
        if (traces.length >= maxInvocations) {
          stopped = 'INVOCATION_LIMIT';
          break outer;
        }
        process.env.OPENAI_ASTRA_ENABLED = arm === 'astra' ? 'true' : 'false';
        process.env.OPENAI_ASTRA_WORKLOADS = arm === 'astra' ? OPERATIONS[operation] : '';
        const attempts: OpenAIAttemptReceipt[] = [];
        const workflows: { source: string; reason: string | null }[] = [];
        const info = console.info;
        console.info = (event: unknown, entry: any) => {
          if (event === 'openai_attempt' && entry.tag === operation) attempts.push(entry);
          if (event === 'openai_workflow' && entry.tag === operation) workflows.push(entry);
        };
        const started = Date.now();
        let output: unknown = null,
          reason: string | null = null;
        try {
          output = await runOperation(operation, scenario, imageUrls[scenario]);
        } catch {
          reason = 'workflow_error';
        } finally {
          console.info = info;
        }
        const model = arm === 'astra' ? 'gpt-6-astra' : baseline;
        const validated =
          reason === null &&
          workflows.length === 1 &&
          workflows[0].source === 'model' &&
          attempts.length > 0 &&
          attempts.at(-1)?.outcome === 'completed' &&
          attempts.every((item) => item.model === model || item.model.startsWith(`${model}-`));
        traces.push({
          operation,
          scenario,
          repeat,
          arm,
          model,
          validated,
          latencyMs: Date.now() - started,
          output: visibleOutput(output),
          reason: reason ?? workflows[0]?.reason ?? null,
          attempts,
        });
        write(path.join(directory, 'private-run.json'), {
          fixtureVersion: FIXTURE_VERSION,
          codeSha,
          pricingDate: OPENAI_PRICE_DATE,
          baseline,
          operation,
          parameters: {
            maxOutputTokens: operation === 'dashboard_concierge' ? 1024 : 4096,
            reasoning: 'Astra low; baseline unchanged',
            maxRetries: 2,
            timeoutMs: 12000,
            conciergeTimeoutOverride: process.env.CONCIERGE_REPLY_TIMEOUT_MS ?? null,
            serviceTier: 'default',
          },
          traces,
          keys,
        });
        console.log(
          JSON.stringify({
            operation,
            completed: traces.length,
            maximum: maxInvocations,
            validated,
          }),
        );
        if (attempts.some((item) => item.usage === null)) {
          stopped = 'UNKNOWN_USAGE_OR_PROVIDER_ACCESS';
          break outer;
        }
      }
    }
  const completeKeys = keys.filter(
    (key) =>
      traces.filter((t) => t.scenario === key.scenario && t.repeat === key.repeat).length === 2,
  );
  const runDigest = digest({ traces, keys });
  const review: Review = {
    runDigest,
    reviewer: 'Tina',
    reviewedAt: null,
    pairs: completeKeys.map((k) => ({ id: k.id, choice: null, critical: null, notes: '' })),
  };
  const blind = completeKeys.map((key) => ({
    id: key.id,
    scenario: fixture(key.scenario),
    repeat: key.repeat,
    A: traces.find((t) => t.scenario === key.scenario && t.repeat === key.repeat && t.arm === key.a)
      ?.output,
    B: traces.find((t) => t.scenario === key.scenario && t.repeat === key.repeat && t.arm === key.b)
      ?.output,
  }));
  write(path.join(directory, 'blind-pairs.json'), blind);
  write(path.join(directory, 'review.json'), review);
  write(path.join(directory, 'assessment.json'), { stopped, ...assessRun(traces, keys, review) });
  console.log(
    `Run saved to ${directory}. Tina must review blind-pairs.json and complete review.json; private-run.json contains the hidden arm mapping.`,
  );
}

async function main() {
  if (
    [values.prepare, values.live, values.report, Boolean(values.observe)].filter(Boolean).length !==
    1
  )
    throw new Error('Choose exactly one of --prepare, --live, --report, --observe <evidence.json>');
  if (values.prepare) return prepare();
  if (values.live) return live();
  if (values.observe) {
    console.log(observationStatus(JSON.parse(fs.readFileSync(values.observe, 'utf8'))));
    return;
  }
  const directory = runPath();
  const { traces, keys } = JSON.parse(
    fs.readFileSync(path.join(directory, 'private-run.json'), 'utf8'),
  );
  const review = JSON.parse(fs.readFileSync(path.join(directory, 'review.json'), 'utf8'));
  const result = assessRun(traces, keys, review);
  write(path.join(directory, 'assessment.json'), result);
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== 'QUALIFIED') process.exitCode = 1;
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Evaluation failed');
  process.exitCode = 1;
});
