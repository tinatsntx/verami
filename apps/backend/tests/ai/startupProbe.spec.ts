import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { create, stub } = vi.hoisted(() => ({ create: vi.fn(), stub: vi.fn() }));
vi.mock('../../src/ai/responsesClient', async (original) => ({
  ...(await original<object>()),
  createResponse: create,
  shouldUseStub: stub,
}));
import { reportOpenAIStartup } from '../../src/ai/startupProbe';

describe('opt-in deployment probe', () => {
  beforeEach(() => {
    vi.stubEnv('OPENAI_ASTRA_ENABLED', 'true');
    vi.stubEnv('OPENAI_ASTRA_WORKLOADS', 'concierge');
    vi.stubEnv('OPENAI_STARTUP_PROBE_ENABLED', 'true');
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    stub.mockReturnValue(false);
    create.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  it('uses the effective concierge model with fixed non-personal input', async () => {
    create.mockResolvedValue({ model: 'gpt-6-astra', output_text: 'READY' });
    await reportOpenAIStartup();
    expect(console.info).toHaveBeenCalledWith(
      'openai_configuration',
      expect.stringContaining('"concierge":"gpt-6-astra"'),
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gpt-6-astra',
        timeoutMs: 12000,
        maxOutputTokens: 1024,
        input: [
          {
            role: 'user',
            content:
              'This is a synthetic deployment health check. Reply with the single word READY.',
          },
        ],
      }),
    );
    expect(console.info).toHaveBeenCalledWith('openai_startup_probe', {
      model: 'gpt-6-astra',
      ok: true,
      reason: null,
    });
  });
  it('does not make paid calls unless explicitly enabled', async () => {
    vi.stubEnv('OPENAI_STARTUP_PROBE_ENABLED', 'false');
    await reportOpenAIStartup();
    expect(create).not.toHaveBeenCalled();
  });
  it('reports an absent key without claiming success', async () => {
    stub.mockReturnValue(true);
    await reportOpenAIStartup();
    expect(create).not.toHaveBeenCalled();
    expect(console.info).toHaveBeenCalledWith(
      'openai_startup_probe',
      expect.objectContaining({ ok: false, reason: 'not_configured' }),
    );
  });
  it('never prints provider error text', async () => {
    create.mockRejectedValue({ status: 401, message: 'secret-key' });
    await reportOpenAIStartup();
    expect(console.info).toHaveBeenCalledWith('openai_startup_probe', {
      ok: false,
      reason: 'provider_access',
    });
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain('secret-key');
  });
});
