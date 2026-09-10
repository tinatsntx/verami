import {
  estimateOpenAIAttemptsCost,
  estimateOpenAIResponseCost,
  estimateOpenAIWorkflowCost,
} from '../src/openaiCost';
import type { OpenAIAttemptReceipt } from '../src/openaiTransport';

const usage = {
  inputTokens: 1000,
  cachedTokens: 100,
  cacheWriteTokens: 200,
  outputTokens: 300,
  reasoningTokens: 50,
};
describe('provider cost estimates', () => {
  const attempt: OpenAIAttemptReceipt = {
    invocationId: 'test',
    attempt: 1,
    model: 'gpt-6-astra',
    responseId: null,
    serviceTier: 'default',
    outcome: 'failed',
    reason: 'incomplete',
    latencyMs: 10,
    usage,
  };
  it('sums billed failures and successful retries exactly once', () => {
    expect(
      estimateOpenAIAttemptsCost([attempt, { ...attempt, attempt: 2, outcome: 'completed' }]),
    ).toEqual({ knownSubtotalUsd: 0.0492, totalUsd: 0.0492, unknownAttempts: 0 });
    expect(() => estimateOpenAIAttemptsCost([attempt, attempt])).toThrow('Duplicate');
  });
  it('reports a known subtotal and unknown total for missing usage or unsupported tiers', () => {
    expect(estimateOpenAIAttemptsCost([attempt, { ...attempt, attempt: 2, usage: null }])).toEqual({
      knownSubtotalUsd: 0.0246,
      totalUsd: null,
      unknownAttempts: 1,
    });
    expect(
      estimateOpenAIAttemptsCost([{ ...attempt, serviceTier: 'priority' }]).totalUsd,
    ).toBeNull();
  });
  it('separates cache reads/writes without double-counting reasoning tokens', () => {
    expect(estimateOpenAIResponseCost('gpt-6-astra', usage)).toBeCloseTo(0.0246);
  });
  it('never invents free usage for missing receipts or unsupported prices', () => {
    expect(estimateOpenAIResponseCost('gpt-6-astra', null)).toBeNull();
    expect(estimateOpenAIResponseCost('unknown', usage)).toBeNull();
    expect(estimateOpenAIResponseCost('gpt-6-astra', { ...usage, inputTokens: 300000 })).toBeNull();
    expect(estimateOpenAIResponseCost('gpt-6-astra', { ...usage, cachedTokens: -1 })).toBeNull();
    expect(estimateOpenAIWorkflowCost(null)).toBeNull();
  });
  it('leaves a retried workflow total unknown when earlier billable usage is unavailable', () => {
    expect(
      estimateOpenAIWorkflowCost({
        model: 'gpt-6-astra',
        responseId: null,
        attempts: 2,
        latencyMs: 100,
        usage,
      }),
    ).toBeNull();
  });
});
