import {
  openAIReasoning,
  openAIOutputBudget,
  openAIOperationOutputBudget,
} from '@duet/conversational-profiler';
import OpenAI from 'openai';
import {
  assertOpenAIResponse,
  openAIErrorReason,
  responseOutputText,
  runOpenAIRequest,
} from '@duet/conversational-profiler';

let cachedApiKey: string | null = null;
let cachedClient: OpenAI | null = null;

export { openAIErrorReason };
export type ResponseMessageRole = 'system' | 'developer' | 'user' | 'assistant';
export type ResponseMessageInput = { role: ResponseMessageRole; content: string };
export type ResponseJsonSchemaConfig = {
  name: string;
  schema: Record<string, unknown>;
  strict?: boolean;
};

type CreateResponseArgs = {
  tag: string;
  model: string;
  input: unknown;
  instructions?: string | null;
  maxOutputTokens?: number;
  tools?: unknown[];
  toolChoice?: unknown;
  jsonSchema?: ResponseJsonSchemaConfig;
  user?: string;
  metadata?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export function shouldUseStub(): boolean {
  return !process.env.OPENAI_API_KEY?.trim();
}

export function getOpenAIClient(): OpenAI | null {
  const apiKey = process.env.OPENAI_API_KEY?.trim() || null;
  if (!apiKey) {
    cachedApiKey = null;
    cachedClient = null;
    return null;
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new OpenAI({ apiKey, maxRetries: 0 });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export function toResponseInput(messages: ResponseMessageInput[]) {
  return messages.map(({ role, content }) => ({ role, content }));
}

export const getResponseOutputText = responseOutputText;

export function parseResponseJson<T>(response: unknown): T | null {
  try {
    return JSON.parse(getResponseOutputText(response)) as T;
  } catch {
    return null;
  }
}

export function extractFunctionToolCalls(
  response: any,
): Array<{ name: string; arguments: Record<string, unknown> | null }> {
  const calls: Array<{ name: string; arguments: Record<string, unknown> | null }> = [];
  for (const item of Array.isArray(response?.output) ? response.output : []) {
    if (item?.type !== 'function_call' || typeof item.name !== 'string' || !item.name.length)
      continue;
    try {
      calls.push({ name: item.name, arguments: JSON.parse(item.arguments) });
    } catch {
      calls.push({ name: item.name, arguments: null });
    }
  }
  return calls;
}

function requestBody(args: CreateResponseArgs) {
  return {
    model: args.model,
    input: args.input as any,
    instructions: args.instructions ?? undefined,
    max_output_tokens:
      args.maxOutputTokens ??
      openAIOperationOutputBudget(args.tag) ??
      openAIOutputBudget(args.model),
    service_tier: 'default',
    reasoning: openAIReasoning(args.model, args.tag),
    store: false,
    tools: args.tools as any,
    tool_choice: args.toolChoice as any,
    user: args.user,
    metadata: args.metadata,
    text: args.jsonSchema
      ? {
          format: {
            type: 'json_schema',
            name: args.jsonSchema.name,
            schema: args.jsonSchema.schema,
            strict: args.jsonSchema.strict ?? true,
          },
        }
      : undefined,
  };
}

export async function createResponse(args: CreateResponseArgs): Promise<any> {
  const client = getOpenAIClient();
  if (!client) throw new Error('OPENAI_API_KEY is not set.');
  return runOpenAIRequest({
    ...args,
    serviceTier: 'default',
    validate: (response) => assertOpenAIResponse(response, Boolean(args.jsonSchema)),
    request: (signal) => client.responses.create(requestBody(args) as any, { signal }),
  });
}

type StreamResponseArgs = Omit<CreateResponseArgs, 'jsonSchema'> & {
  onTextDelta?: (delta: string) => void;
};

export async function streamResponse(
  args: StreamResponseArgs,
): Promise<{ response: any; outputText: string }> {
  const client = getOpenAIClient();
  if (!client) throw new Error('OPENAI_API_KEY is not set.');
  let textBuffer = '';
  const response = await runOpenAIRequest({
    ...args,
    serviceTier: 'default',
    retry: false,
    validate: (result) => assertOpenAIResponse(result),
    request: async (signal) => {
      const stream = client.responses.stream(requestBody(args) as any, { signal });
      stream.on('response.output_text.delta', (event: any) => {
        if (signal.aborted || typeof event?.delta !== 'string') return;
        textBuffer += event.delta;
        args.onTextDelta?.(event.delta);
      });
      return stream.finalResponse();
    },
  });
  return { response, outputText: textBuffer || getResponseOutputText(response) };
}
