import { beforeEach, describe, expect, it, vi } from 'vitest';

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('../../src/ai/responsesClient', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createResponse: create,
}));
vi.mock('../../src/ai/openai', () => ({ shouldUseStub: () => false }));

import { generateProfileStory } from '../../src/ai/profileStory';
import { generateDashboardConciergeReply } from '../../src/services/dashboardConcierge';

function assertStrictObjects(schema: any): void {
  if (!schema || typeof schema !== 'object') return;
  if (schema.properties) {
    expect(schema.additionalProperties).toBe(false);
    expect([...schema.required].sort()).toEqual(Object.keys(schema.properties).sort());
    Object.values(schema.properties).forEach(assertStrictObjects);
  }
  if (schema.items) assertStrictObjects(schema.items);
}

describe('strict workflow response contracts', () => {
  beforeEach(() => create.mockReset());
  it('falls back on a profile with the wrong field types', async () => {
    create.mockResolvedValue({ output_text: '{"summary":{"private":"data"},"tagline":null}' });
    const result = await generateProfileStory({
      intake: { basics: {}, location: { city: 'Austin' }, preferences: {} } as any,
    });
    expect(typeof result.summary).toBe('string');
    expect(result.summary).not.toContain('private');
  });
  it('accepts a nullable profile tagline and sends a valid strict schema', async () => {
    create.mockResolvedValue({ output_text: '{"summary":"A thoughtful profile.","tagline":null}' });
    const result = await generateProfileStory({ intake: {} as any });
    expect(result).toEqual({ summary: 'A thoughtful profile.', tagline: undefined });
    assertStrictObjects(create.mock.calls[0][0].jsonSchema.schema);
  });
  it('normalizes null suggestions while preserving the concise assistant text', async () => {
    create.mockResolvedValue({
      output_text: '{"assistantText":"Try a public coffee shop.","suggestions":null}',
    });
    const result = await generateDashboardConciergeReply({
      mode: 'coach',
      text: 'Help',
      history: [],
    });
    expect(result.source).toBe('model');
    expect(result.assistantText).toBe('Try a public coffee shop.');
    expect(result.suggestions).toBeUndefined();
    expect(create.mock.calls[0][0].timeoutMs).toBe(12000);
    assertStrictObjects(create.mock.calls[0][0].jsonSchema.schema);
  });
  it('marks malformed JSON as fallback instead of displaying raw JSON as success', async () => {
    create.mockResolvedValue({ output_text: '{"wrong":"shape"}' });
    const result = await generateDashboardConciergeReply({
      mode: 'coach',
      text: 'Help',
      history: [],
    });
    expect(result.source).toBe('fallback');
    expect(result.fallbackReason).toBe('invalid_output');
    expect(result.assistantText).not.toContain('"wrong"');
  });
  it('requires real draft suggestions in comms mode', async () => {
    create.mockResolvedValue({ output_text: '{"assistantText":"Try coffee.","suggestions":null}' });
    const result = await generateDashboardConciergeReply({
      mode: 'comms',
      text: 'Help',
      history: [],
    });
    expect(result.source).toBe('fallback');
    expect(result.fallbackReason).toBe('missing_suggestions');
  });
});
