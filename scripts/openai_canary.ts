import fs from 'fs';
import path from 'path';
import { createResponse, streamResponse } from '../apps/backend/src/ai/responsesClient';
import { generateProfileStory } from '../apps/backend/src/ai/profileStory';
import { generateDashboardConciergeReply } from '../apps/backend/src/services/dashboardConcierge';
import { reRankWithPersona } from '../apps/backend/src/match/reRanker';
import {
  openAIErrorReason,
  OPENAI_WORKLOADS,
  type OpenAIUsage,
} from '@duet/conversational-profiler';
import {
  estimateOpenAIResponseCost,
  OPENAI_PRICE_DATE,
} from '../packages/conversational-profiler/src/openaiCost';

// Deliberately synthetic and DB-free. Load credentials in the calling process, never from this script.
async function main() {
  if (!process.argv.includes('--live') || !process.env.OPENAI_API_KEY?.trim()) {
    throw new Error(
      'Use --live with a configured OPENAI_API_KEY; this sends bounded paid requests.',
    );
  }
  const allowed = ['gpt-4o-mini', 'gpt-5.2', 'gpt-6-astra', 'gpt-5.6-luna'];
  const models = [
    ...new Set(
      (process.env.OPENAI_CANARY_MODELS || allowed.join(','))
        .split(',')
        .map((model) => model.trim()),
    ),
  ];
  if (!models.length || models.some((model) => !allowed.includes(model)))
    throw new Error('Unsupported canary model');
  // Limit each run to at most 20 calls, no retries, and 12 seconds per call.
  process.env.OPENAI_RETRY_MAX = '0';
  process.env.OPENAI_REQUEST_TIMEOUT_MS = '12000';
  process.env.DASHBOARD_CONCIERGE_TIMEOUT_MS = '12000';
  process.env.OPENAI_ASTRA_ENABLED = 'true';
  process.env.OPENAI_ASTRA_WORKLOADS = '';
  process.env.OPENAI_ASTRA_REASONING_EFFORT = 'low';
  process.env.OPENAI_ASTRA_MAX_OUTPUT_TOKENS = '4096';
  process.env.RERANK_MAX_OUTPUT_TOKENS = '4096';
  for (const key of Object.keys(process.env)) {
    if (key.endsWith('_REASONING_EFFORT') && key !== 'OPENAI_ASTRA_REASONING_EFFORT')
      delete process.env[key];
  }
  const info = console.info;
  let events: { name: string; value: Record<string, any> }[] = [];
  // Capture only the sanitized telemetry emitted by our wrappers. Never persist response text.
  console.info = (name: unknown, value: unknown) => {
    if (
      typeof name === 'string' &&
      ['openai_request', 'openai_workflow'].includes(name) &&
      value &&
      typeof value === 'object'
    )
      events.push({ name, value: value as Record<string, any> });
  };
  const traces = [];
  try {
    for (const model of models) {
      process.env.OPENAI_MODEL = model;
      for (const variable of Object.values(OPENAI_WORKLOADS)) process.env[variable] = model;
      const checks: { name: string; run: () => Promise<boolean> }[] = [
        {
          name: 'profile_schema',
          run: async () => {
            const result = await generateProfileStory({
              intake: {
                basics: { relationshipIntent: 'long_term' },
                location: { city: 'Austin' },
                preferences: { values: ['kindness'], interests: ['hiking'] },
              } as any,
            });
            return typeof result.summary === 'string' && result.summary.trim().length > 0;
          },
        },
        {
          name: 'concierge_schema',
          run: async () => {
            const result = await generateDashboardConciergeReply({
              mode: 'comms',
              history: [],
              text: 'Draft two brief invitations to meet for coffee in a public place. Do not send anything.',
            });
            return result.source === 'model' && (result.suggestions?.length ?? 0) >= 2;
          },
        },
        {
          name: 'rerank_schema',
          run: async () => {
            const result = await reRankWithPersona({
              seeker: {
                context: {
                  interests: ['hiking'],
                  values: ['kindness'],
                  availability: ['Weekends'],
                  lifestyle: {},
                },
              },
              analyses: [1, 2, 3].map((n) => ({
                candidate: {
                  id: `synthetic-${n}`,
                  name: `Fixture ${n}`,
                  interests: ['hiking'],
                  values: ['kindness'],
                  availability: ['Weekends'],
                },
                score: 70,
                features: {
                  interestOverlap: ['hiking'],
                  availabilityOverlap: ['Weekends'],
                  lifestyleAlignment: [],
                  lifestyleDifferences: [],
                },
                breakdown: {
                  interestRatio: 0.5,
                  availabilityRatio: 1,
                  lifestyleAffinity: 0.5,
                  distanceKm: null,
                },
              })) as any,
            });
            return result?.items.length === 3;
          },
        },
        {
          name: 'streaming',
          run: async () => {
            let deltaCount = 0;
            const result = await streamResponse({
              tag: 'astra_canary_stream',
              model,
              maxOutputTokens: 1024,
              input: [{ role: 'user', content: 'Reply with the single word Ready.' }],
              onTextDelta: () => {
                deltaCount += 1;
              },
            });
            return result.outputText.trim().length > 0 && deltaCount > 0;
          },
        },
        {
          name: 'responses_tool_call',
          run: async () => {
            const result = await createResponse({
              tag: 'astra_canary_tool',
              model,
              maxOutputTokens: 1024,
              input: [
                {
                  role: 'user',
                  content:
                    'Call choose_slot with slot_id saturday_1400. This is a synthetic test; no scheduling occurs.',
                },
              ],
              tools: [
                {
                  type: 'function',
                  name: 'choose_slot',
                  description: 'Return a synthetic slot choice; no side effects.',
                  parameters: {
                    type: 'object',
                    properties: { slot_id: { type: 'string', enum: ['saturday_1400'] } },
                    required: ['slot_id'],
                    additionalProperties: false,
                  },
                  strict: true,
                },
              ],
              toolChoice: { type: 'function', name: 'choose_slot' },
            });
            return (
              result.output?.some(
                (item: any) =>
                  item.type === 'function_call' &&
                  item.name === 'choose_slot' &&
                  JSON.parse(item.arguments).slot_id === 'saturday_1400',
              ) === true
            );
          },
        },
      ];
      for (const check of checks) {
        events = [];
        const start = Date.now();
        let valid = false;
        let failure: string | null = null;
        try {
          valid = await check.run();
        } catch (error) {
          failure = openAIErrorReason(error);
        }
        const request = events.find((event) => event.name === 'openai_request')?.value;
        const workflow = events.find((event) => event.name === 'openai_workflow')?.value;
        const success =
          valid && request?.outcome === 'completed' && workflow?.source !== 'fallback';
        const usage: OpenAIUsage | null =
          request && typeof request.inputTokens === 'number'
            ? {
                inputTokens: request.inputTokens,
                outputTokens: request.outputTokens,
                cachedTokens: request.cachedTokens,
                cacheWriteTokens: request.cacheWriteTokens,
                reasoningTokens: request.reasoningTokens,
              }
            : null;
        const trace = {
          model: request?.model ?? model,
          check: check.name,
          success,
          reason:
            failure ?? workflow?.reason ?? request?.reason ?? (success ? null : 'invalid_output'),
          latency_ms: Date.now() - start,
          attempts: request?.attempts ?? 0,
          usage,
          estimated_cost_usd: estimateOpenAIResponseCost(request?.model ?? model, usage),
          pricing_date: OPENAI_PRICE_DATE,
        };
        traces.push(trace);
        console.log(JSON.stringify(trace));
      }
    }
  } finally {
    console.info = info;
  }
  const summary = {
    passed: traces.filter((trace) => trace.success).length,
    total: traces.length,
    release_ready: false,
    note: 'Plumbing canaries only. Human quality/safety review, representative latency/cost and deployed baseline are still required.',
  };
  fs.mkdirSync(path.join(process.cwd(), 'test-results'), { recursive: true });
  fs.writeFileSync(
    path.join(process.cwd(), 'test-results/openai-canary.json'),
    JSON.stringify({ summary, traces }, null, 2),
  );
  console.log(JSON.stringify(summary));
  if (traces.some((trace) => !trace.success)) process.exitCode = 1;
}

main().catch(() => {
  console.error('Canary failed; check configured credentials and sanitized workflow telemetry.');
  process.exitCode = 1;
});
