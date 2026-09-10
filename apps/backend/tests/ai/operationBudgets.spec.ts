import { afterEach, describe, expect, it, vi } from 'vitest';
const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('openai', () => ({
  default: class {
    responses = { create };
  },
}));
import { createResponse } from '../../src/ai/responsesClient';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
describe('matched production output budgets', () => {
  it.each(['gpt-5.2', 'gpt-6-astra'])('caps each arm explicitly for %s', async (model) => {
    vi.stubEnv('OPENAI_API_KEY', 'test-key');
    vi.stubEnv('OPENAI_ASTRA_MAX_OUTPUT_TOKENS', '8192');
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    create.mockResolvedValue({ status: 'completed', output_text: 'Ready' });
    for (const [tag, budget] of [
      ['dashboard_concierge', 1024],
      ['extract_snapshot', 4096],
      ['calendar_suggest', 4096],
      ['photo_analyze', 4096],
    ] as const) {
      await createResponse({ tag, model, input: [] });
      expect(create).toHaveBeenLastCalledWith(
        expect.objectContaining({
          max_output_tokens: budget,
          service_tier: 'default',
          store: false,
        }),
        expect.anything(),
      );
    }
  });
});
