import {
  assertOpenAIResponse,
  getOpenAIReceipt,
  openAIErrorReason,
  runOpenAIRequest,
} from '../src/openaiTransport';

describe('bounded OpenAI transport', () => {
  const originalEnv = process.env;
  beforeEach(() => {
    jest.useFakeTimers();
    process.env = { ...originalEnv, OPENAI_RETRY_MAX: '2', OPENAI_RETRY_BASE_MS: '10' };
    jest.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => {
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
    jest.restoreAllMocks();
    process.env = originalEnv;
  });
  const args = { tag: 'test', model: 'gpt-5.2', timeoutMs: 1000 };

  it('makes at most three attempts with one retry owner', async () => {
    const request = jest.fn().mockRejectedValue({ status: 429 });
    const result = runOpenAIRequest({ ...args, request });
    const assertion = expect(result).rejects.toEqual({ status: 429 });
    await jest.runAllTimersAsync();
    await assertion;
    expect(request).toHaveBeenCalledTimes(3);
    const entries = (console.info as jest.Mock).mock.calls
      .filter(([name]) => name === 'openai_attempt')
      .map(([, entry]) => entry);
    expect(entries.map((entry) => entry.attempt)).toEqual([1, 2, 3]);
    expect(new Set(entries.map((entry) => entry.invocationId)).size).toBe(1);
    expect(entries.every((entry) => entry.usage === null)).toBe(true);
  });

  it('preserves a failed attempt alongside the successful retry without inventing usage', async () => {
    const response = { output_text: 'ready', usage: { input_tokens: 10, output_tokens: 5 } };
    const request = jest
      .fn()
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce(response);
    const result = runOpenAIRequest({ ...args, serviceTier: 'default', request });
    await jest.runAllTimersAsync();
    const receipt = getOpenAIReceipt(await result);
    expect(receipt?.attemptReceipts).toHaveLength(2);
    expect(receipt?.attemptReceipts?.[0]).toMatchObject({ outcome: 'failed', usage: null });
    expect(receipt?.attemptReceipts?.[1]).toMatchObject({
      outcome: 'completed',
      serviceTier: 'default',
      usage: { inputTokens: 10 },
    });
  });

  it.each([
    { status: 429, code: 'insufficient_quota' },
    { status: 429, error: { code: 'insufficient_quota' } },
    { status: 429, type: 'insufficient_quota' },
  ])('does not retry exhausted quota or expose provider error messages', async (error) => {
    const request = jest.fn().mockRejectedValue({ ...error, message: 'private secret' });
    await expect(runOpenAIRequest({ ...args, request })).rejects.toMatchObject(error);
    expect(request).toHaveBeenCalledTimes(1);
    expect(openAIErrorReason(error)).toBe('quota_exhausted');
    expect(console.info).toHaveBeenCalledWith(
      'openai_request',
      expect.objectContaining({ reason: 'quota_exhausted', attempts: 1 }),
    );
    expect(JSON.stringify((console.info as jest.Mock).mock.calls)).not.toContain('private secret');
  });

  it('keeps ordinary and unknown 429 responses classified as rate limits', () => {
    expect(openAIErrorReason({ status: 429, code: 'rate_limit_exceeded' })).toBe('rate_limited');
    expect(openAIErrorReason({ status: 429 })).toBe('rate_limited');
  });

  it.each([
    'credit_balance_exhausted',
    'organization_spend_limit_exceeded',
    'project_spend_limit_exceeded',
    'organization_usage_limit_exceeded',
  ])('reports the specific allowed billing category %s without retrying', async (code) => {
    const error = { status: 429, code, type: 'insufficient_quota' };
    const request = jest.fn().mockRejectedValue(error);
    await expect(runOpenAIRequest({ ...args, request })).rejects.toMatchObject(error);
    expect(openAIErrorReason(error)).toBe(code);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('aborts the underlying request and rejects at the total deadline', async () => {
    let signal: AbortSignal | undefined;
    const request = jest.fn((incoming: AbortSignal) => {
      signal = incoming;
      return new Promise<object>(() => undefined);
    });
    const result = runOpenAIRequest({ ...args, request });
    const assertion = expect(result).rejects.toMatchObject({ reason: 'timeout' });
    await jest.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(signal?.aborted).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does no work for an already canceled caller', async () => {
    const controller = new AbortController();
    controller.abort();
    const request = jest.fn();
    await expect(
      runOpenAIRequest({ ...args, signal: controller.signal, request }),
    ).rejects.toMatchObject({ reason: 'aborted' });
    expect(request).not.toHaveBeenCalled();
    expect(
      (console.info as jest.Mock).mock.calls.filter(([name]) => name === 'openai_attempt'),
    ).toHaveLength(0);
  });

  it('cancels retry backoff without leaving timers or starting another request', async () => {
    const controller = new AbortController();
    const request = jest.fn().mockRejectedValue({ status: 503 });
    const result = runOpenAIRequest({ ...args, signal: controller.signal, request });
    const assertion = expect(result).rejects.toMatchObject({ reason: 'aborted' });
    await jest.advanceTimersByTimeAsync(1);
    controller.abort();
    await assertion;
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('honors Retry-After and refuses retries beyond the deadline', async () => {
    const request = jest.fn().mockRejectedValue({ status: 429, headers: { 'retry-after': '5' } });
    await expect(runOpenAIRequest({ ...args, request })).rejects.toMatchObject({
      reason: 'retry_deadline',
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('does not retry bad requests or leak error text', async () => {
    const request = jest
      .fn()
      .mockRejectedValue({ status: 400, message: 'private@example.test secret prompt' });
    await expect(runOpenAIRequest({ ...args, request })).rejects.toMatchObject({ status: 400 });
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.stringify((console.info as jest.Mock).mock.calls)).not.toContain(
      'private@example.test',
    );
  });

  it('records usage for incomplete responses without calling them successful', async () => {
    const response = {
      status: 'incomplete',
      model: 'gpt-5.2',
      usage: { input_tokens: 10, output_tokens: 240 },
    };
    const request = jest.fn().mockResolvedValue(response);
    await expect(
      runOpenAIRequest({ ...args, request, validate: assertOpenAIResponse }),
    ).rejects.toMatchObject({ reason: 'incomplete' });
    expect(getOpenAIReceipt(response)?.usage?.outputTokens).toBe(240);
    const failure = await runOpenAIRequest({
      ...args,
      request,
      validate: assertOpenAIResponse,
    }).catch((error) => error);
    expect(getOpenAIReceipt(failure)?.usage?.outputTokens).toBe(240);
    expect(getOpenAIReceipt(failure)?.attemptReceipts?.[0]).toMatchObject({
      outcome: 'failed',
      reason: 'incomplete',
      usage: { outputTokens: 240 },
    });
    expect(console.info).toHaveBeenCalledWith(
      'openai_request',
      expect.objectContaining({ outcome: 'failed', outputTokens: 240 }),
    );
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No' }] }] }, 'refused'],
    [{ output_text: '' }, 'empty_output'],
    [{ output_text: 'not json' }, 'invalid_output'],
  ])('rejects unusable output: %s', (response, reason) => {
    expect(() => assertOpenAIResponse(response, true)).toThrow(reason as string);
  });
});
