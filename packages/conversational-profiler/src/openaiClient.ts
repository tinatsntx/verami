import { openAIReasoning, openAIOutputBudget } from './openaiModels';
import OpenAI from 'openai';
import { assertOpenAIResponse, responseOutputText, runOpenAIRequest } from './openaiTransport';

let cachedClient: OpenAI | null = null;
let cachedApiKey: string | null = null;

export function getOpenAIClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error('OPENAI_API_KEY is not set; cannot call LLM.');
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new OpenAI({ apiKey, maxRetries: 0 });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export const getResponseOutputText = responseOutputText;

type CreateJsonResponseArgs = {
  tag: string;
  model: string;
  input: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  schemaName: string;
  schema: Record<string, unknown>;
  signal?: AbortSignal;
  timeoutMs?: number;
  maxOutputTokens?: number;
};

export async function createJsonResponse(args: CreateJsonResponseArgs): Promise<any> {
  const client = getOpenAIClient();
  return runOpenAIRequest({
    ...args,
    serviceTier: 'default',
    validate: (response) => assertOpenAIResponse(response, true),
    request: (signal) =>
      client.responses.create(
        {
          model: args.model,
          service_tier: 'default',
          input: args.input,
          max_output_tokens: args.maxOutputTokens ?? openAIOutputBudget(args.model),
          reasoning: openAIReasoning(args.model, args.tag),
          store: false,
          text: {
            format: {
              type: 'json_schema',
              name: args.schemaName,
              schema: args.schema,
              strict: true,
            },
          },
        } as any,
        { signal },
      ),
  });
}
