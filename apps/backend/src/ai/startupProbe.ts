import {
  OPENAI_WORKLOADS,
  resolveOpenAIModel,
  openAIErrorReason,
} from '@duet/conversational-profiler';
import { createResponse, getResponseOutputText, shouldUseStub } from './responsesClient';

/** Deployment proof only: fixed synthetic input, no member data, tools, or database writes. */
export async function reportOpenAIStartup(): Promise<void> {
  try {
    const models = Object.fromEntries(
      Object.keys(OPENAI_WORKLOADS).map((workload) => [
        workload,
        resolveOpenAIModel(workload as keyof typeof OPENAI_WORKLOADS),
      ]),
    );
    console.info('openai_configuration', JSON.stringify({ configured: !shouldUseStub(), models }));
    if (process.env.OPENAI_STARTUP_PROBE_ENABLED !== 'true') return;
    const model = models.concierge;
    if (shouldUseStub()) {
      console.info('openai_startup_probe', { model, ok: false, reason: 'not_configured' });
      return;
    }
    const response = await createResponse({
      tag: 'startup_probe',
      model,
      timeoutMs: 12000,
      maxOutputTokens: 1024,
      input: [
        {
          role: 'user',
          content: 'This is a synthetic deployment health check. Reply with the single word READY.',
        },
      ],
    });
    const ok = getResponseOutputText(response).replace(/[.!]/g, '').trim() === 'READY';
    console.info('openai_startup_probe', {
      model: response.model ?? model,
      ok,
      reason: ok ? null : 'invalid_output',
    });
  } catch (error) {
    console.info('openai_startup_probe', { ok: false, reason: openAIErrorReason(error) });
  }
}
