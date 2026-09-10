import type { OpenAIReceipt, OpenAIUsage } from './openaiTransport';

// Standard short-context USD / million tokens. Estimates, not provider billing receipts.
// Source checked 2026-09-09: https://developers.openai.com/api/docs/pricing
export const OPENAI_PRICE_DATE = '2026-09-09';
const prices: Record<string, { input: number; cached: number; write?: number; output: number }> = {
  'gpt-6-astra': { input: 10, cached: 1, write: 12.5, output: 50 },
  'gpt-5.6-luna': { input: 0.2, cached: 0.02, write: 0.25, output: 1.2 },
  'gpt-5.2': { input: 1.75, cached: 0.175, output: 14 },
  'gpt-4o-mini': { input: 0.15, cached: 0.075, output: 0.6 },
};

export function estimateOpenAIResponseCost(
  model: string,
  usage: OpenAIUsage | null,
): number | null {
  const family = Object.keys(prices).find((name) => model === name || model.startsWith(`${name}-`));
  if (!family || !usage) return null;
  const price = prices[family];
  if (
    Object.values(usage).some((value) => !Number.isInteger(value) || value < 0) ||
    usage.inputTokens > 272000 ||
    usage.cachedTokens + usage.cacheWriteTokens > usage.inputTokens ||
    (usage.cacheWriteTokens > 0 && price.write === undefined)
  )
    return null;
  const ordinary = usage.inputTokens - usage.cachedTokens - usage.cacheWriteTokens;
  // Reasoning is already included in outputTokens; do not charge it twice.
  return (
    (ordinary * price.input +
      usage.cachedTokens * price.cached +
      usage.cacheWriteTokens * (price.write ?? 0) +
      usage.outputTokens * price.output) /
    1_000_000
  );
}

export function estimateOpenAIWorkflowCost(receipt: OpenAIReceipt | null): number | null {
  // Failed/retried attempts may have unreported billable tokens. Do not pretend they cost zero.
  return receipt?.attempts === 1 ? estimateOpenAIResponseCost(receipt.model, receipt.usage) : null;
}
