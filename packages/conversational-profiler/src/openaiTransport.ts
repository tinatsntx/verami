/** Shared, bounded transport policy. Receipts never contain prompts or user data. */
export type OpenAIUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
};

export type OpenAIReceipt = {
  model: string;
  responseId: string | null;
  attempts: number;
  latencyMs: number;
  usage: OpenAIUsage | null;
  attemptReceipts?: OpenAIAttemptReceipt[];
};

export type OpenAIAttemptReceipt = {
  invocationId: string;
  attempt: number;
  model: string;
  responseId: string | null;
  serviceTier: string | null;
  outcome: 'completed' | 'failed';
  reason: string | null;
  latencyMs: number;
  usage: OpenAIUsage | null;
};

export class OpenAIRequestError extends Error {
  constructor(public readonly reason: string) {
    super(reason);
    this.name = 'OpenAIRequestError';
  }
}

const receipts = new WeakMap<object, OpenAIReceipt>();
const retryableStatuses = new Set([408, 409, 429, 500, 502, 503, 504]);
const billingFailureCodes = new Set([
  'credit_balance_exhausted',
  'organization_spend_limit_exceeded',
  'project_spend_limit_exceeded',
  'organization_usage_limit_exceeded',
]);

function boundedInteger(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = Number(value);
  return value?.trim() && Number.isInteger(parsed)
    ? Math.max(min, Math.min(max, parsed))
    : fallback;
}

function record(value: unknown): Record<string, any> {
  return value && typeof value === 'object' ? (value as Record<string, any>) : {};
}

export function openAIErrorReason(error: unknown): string {
  if (error instanceof OpenAIRequestError) return error.reason;
  const item = record(error);
  if (item.name === 'AbortError' || item.name === 'APIUserAbortError') return 'aborted';
  if (item.status === 400) return 'invalid_request';
  if (item.status === 401 || item.status === 403) return 'provider_access';
  if (item.status === 429) {
    // The SDK exposes provider codes at the top level; support nested error fixtures too.
    const code = item.code ?? record(item.error).code;
    if (billingFailureCodes.has(code)) return code;
    const type = item.type ?? record(item.error).type;
    return code === 'insufficient_quota' || type === 'insufficient_quota'
      ? 'quota_exhausted'
      : 'rate_limited';
  }
  return 'provider_error';
}

export function responseOutputText(response: unknown): string {
  const item = record(response);
  if (typeof item.output_text === 'string' && item.output_text.trim())
    return item.output_text.trim();
  return (Array.isArray(item.output) ? item.output : [])
    .filter((output: any) => output?.type === 'message')
    .flatMap((output: any) => (Array.isArray(output.content) ? output.content : []))
    .filter((part: any) => part?.type === 'output_text' && typeof part.text === 'string')
    .map((part: any) => part.text.trim())
    .filter(Boolean)
    .join('\n');
}

export function assertOpenAIResponse(response: unknown, json = false): void {
  const item = record(response);
  if (item.status && item.status !== 'completed') {
    throw new OpenAIRequestError(item.status === 'incomplete' ? 'incomplete' : 'provider_error');
  }
  const output = Array.isArray(item.output) ? item.output : [];
  if (
    output.some((entry: any) => entry?.content?.some?.((part: any) => part?.type === 'refusal'))
  ) {
    throw new OpenAIRequestError('refused');
  }
  const text = responseOutputText(item);
  if (!text && !(output.some((entry: any) => entry?.type === 'function_call') && !json)) {
    throw new OpenAIRequestError('empty_output');
  }
  if (json) {
    try {
      JSON.parse(text);
    } catch {
      throw new OpenAIRequestError('invalid_output');
    }
  }
}

export function getOpenAIReceipt(response: unknown): OpenAIReceipt | null {
  return response && typeof response === 'object' ? (receipts.get(response) ?? null) : null;
}

export function openAIUsage(response: unknown): OpenAIUsage | null {
  const usage = record(record(response).usage);
  if (typeof usage.input_tokens !== 'number' || typeof usage.output_tokens !== 'number')
    return null;
  return {
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    cachedTokens: usage.input_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: usage.input_tokens_details?.cache_write_tokens ?? 0,
    reasoningTokens: usage.output_tokens_details?.reasoning_tokens ?? 0,
  };
}

function safeLabel(value: string): string {
  return /^[a-zA-Z0-9_.:-]{1,100}$/.test(value) ? value : 'unknown';
}

export function logOpenAIOutcome(
  tag: string,
  model: string,
  source: 'model' | 'fallback' | 'error',
  reason: string | null,
): void {
  console.info('openai_workflow', {
    tag: safeLabel(tag),
    model: safeLabel(model),
    source,
    reason: reason ? safeLabel(reason) : null,
  });
}

function retryDelay(error: unknown, attempt: number): number {
  const headers = record(error).headers;
  const retryAfter =
    typeof headers?.get === 'function' ? headers.get('retry-after') : headers?.['retry-after'];
  const base = boundedInteger(process.env.OPENAI_RETRY_BASE_MS, 250, 10, 5000) * 2 ** attempt;
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    if (Number.isFinite(delay)) return Math.max(base, delay);
  }
  return base;
}

function canRetry(error: unknown): boolean {
  if (error instanceof OpenAIRequestError) return false;
  const item = record(error);
  const reason = openAIErrorReason(error);
  if (['aborted', 'quota_exhausted'].includes(reason) || billingFailureCodes.has(reason))
    return false;
  if (retryableStatuses.has(item.status)) return true;
  return (
    ['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN'].includes(item.code) ||
    item.name === 'APIConnectionError' ||
    item.name === 'APIConnectionTimeoutError'
  );
}

export async function runOpenAIRequest<T extends object>(args: {
  tag: string;
  model: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Streaming cannot safely replay after emitting output. */
  retry?: boolean;
  /** Requested processing tier, used only when the provider omits its actual tier. */
  serviceTier?: string;
  validate?: (response: T) => void;
  request: (signal: AbortSignal) => Promise<T>;
}): Promise<T> {
  const startedAt = Date.now();
  // Node 20 and browsers expose Web Crypto; no Node-only import in this shared bundle.
  const invocationId = (
    globalThis as unknown as { crypto: { randomUUID(): string } }
  ).crypto.randomUUID();
  const attemptReceipts: OpenAIAttemptReceipt[] = [];
  const timeoutMs =
    args.timeoutMs ?? boundedInteger(process.env.OPENAI_REQUEST_TIMEOUT_MS, 12000, 1000, 120000);
  const controller = new AbortController();
  const abort = () => controller.abort(new OpenAIRequestError('aborted'));
  args.signal?.addEventListener('abort', abort, { once: true });
  if (args.signal?.aborted) abort();
  const timer = setTimeout(() => controller.abort(new OpenAIRequestError('timeout')), timeoutMs);
  const maxRetries =
    args.retry === false ? 0 : boundedInteger(process.env.OPENAI_RETRY_MAX, 2, 0, 2);
  let attempts = 0;
  let lastUsage: OpenAIUsage | null = null;
  let lastReceipt: OpenAIReceipt | null = null;
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(controller.signal.reason);
    controller.signal.addEventListener('abort', onAbort, { once: true });
    if (controller.signal.aborted) onAbort();
  });
  // Mark this handled even when a pre-aborted request exits before the first race.
  void aborted.catch(() => undefined);
  try {
    for (;;) {
      if (controller.signal.aborted) throw controller.signal.reason;
      attempts += 1;
      const attemptStartedAt = Date.now();
      let attemptResponse: T | undefined;
      const finishAttempt = (error?: unknown) => {
        const response = attemptResponse ?? record(error).response ?? error;
        const entry: OpenAIAttemptReceipt = {
          invocationId,
          attempt: attempts,
          model: safeLabel(record(response).model ?? args.model),
          responseId:
            typeof record(response).id === 'string' ? safeLabel(record(response).id) : null,
          serviceTier:
            typeof record(response).service_tier === 'string'
              ? safeLabel(record(response).service_tier)
              : (args.serviceTier ?? null),
          outcome: error === undefined ? 'completed' : 'failed',
          reason: error === undefined ? null : openAIErrorReason(error),
          latencyMs: Date.now() - attemptStartedAt,
          usage: openAIUsage(response),
        };
        attemptReceipts.push(entry);
        console.info('openai_attempt', { tag: safeLabel(args.tag), ...entry });
      };
      try {
        const response = await Promise.race([args.request(controller.signal), aborted]);
        attemptResponse = response;
        if (controller.signal.aborted) throw controller.signal.reason;
        const receipt = {
          model: record(response).model ?? args.model,
          responseId: record(response).id ?? null,
          attempts,
          latencyMs: Date.now() - startedAt,
          usage: openAIUsage(response),
          attemptReceipts,
        };
        receipts.set(response, receipt);
        lastReceipt = receipt;
        lastUsage = receipt.usage;
        args.validate?.(response);
        finishAttempt();
        console.info('openai_request', {
          invocationId,
          tag: safeLabel(args.tag),
          model: safeLabel(receipt.model),
          outcome: 'completed',
          attempts,
          latencyMs: receipt.latencyMs,
          ...receipt.usage,
        });
        return response;
      } catch (error) {
        finishAttempt(controller.signal.aborted ? controller.signal.reason : error);
        if (controller.signal.aborted) throw controller.signal.reason;
        if (attempts > maxRetries || !canRetry(error)) throw error;
        const delay = retryDelay(error, attempts - 1);
        if (delay >= timeoutMs - (Date.now() - startedAt))
          throw new OpenAIRequestError('retry_deadline');
        let waitTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            new Promise<void>((resolve) => {
              waitTimer = setTimeout(resolve, delay);
            }),
            aborted,
          ]);
        } finally {
          clearTimeout(waitTimer);
        }
      }
    }
  } catch (error) {
    if (error && typeof error === 'object') {
      receipts.set(error, {
        model: args.model,
        responseId: lastReceipt?.responseId ?? null,
        attempts,
        latencyMs: Date.now() - startedAt,
        usage: lastReceipt?.usage ?? null,
        attemptReceipts,
      });
    }
    console.info('openai_request', {
      invocationId,
      tag: safeLabel(args.tag),
      model: safeLabel(args.model),
      outcome: 'failed',
      reason: openAIErrorReason(error),
      attempts,
      latencyMs: Date.now() - startedAt,
      ...lastUsage,
    });
    throw error;
  } finally {
    clearTimeout(timer);
    args.signal?.removeEventListener('abort', abort);
    if (onAbort) controller.signal.removeEventListener('abort', onAbort);
  }
}
