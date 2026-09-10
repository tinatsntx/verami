import { estimateOpenAIResponseCost, estimateOpenAIWorkflowCost } from '../src/openaiCost';

const usage = {
  inputTokens: 1000,
  cachedTokens: 100,
  cacheWriteTokens: 200,
  outputTokens: 300,
  reasoningTokens: 50,
};
describe('provider cost estimates', () => {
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
