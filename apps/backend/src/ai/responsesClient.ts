import OpenAI from "openai";

let cachedApiKey: string | null = null;

export function shouldUseStub(): boolean {
  return !getApiKey();
}

const DEFAULT_RETRY_MAX = 2;
const DEFAULT_RETRY_BASE_MS = 250;
const RETRYABLE_STATUS_CODES = new Set([408, 409, 429, 500, 502, 503, 504]);

let cachedClient: OpenAI | null = null;

export type ResponseMessageRole = "system" | "developer" | "user" | "assistant";

export type ResponseMessageInput = {
  role: ResponseMessageRole;
  content: string;
};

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
  temperature?: number;
  maxOutputTokens?: number;
  tools?: unknown[];
  toolChoice?: unknown;
  jsonSchema?: ResponseJsonSchemaConfig;
  user?: string;
  metadata?: Record<string, string>;
};

function getRetryMax(): number {
  const raw = Number.parseInt(process.env.OPENAI_RETRY_MAX ?? "", 10);
  if (!Number.isFinite(raw) || raw < 0) {
    return DEFAULT_RETRY_MAX;
  }
  return raw;
}

function getRetryBaseMs(): number {
  const raw = Number.parseInt(process.env.OPENAI_RETRY_BASE_MS ?? "", 10);
  if (!Number.isFinite(raw) || raw < 10) {
    return DEFAULT_RETRY_BASE_MS;
  }
  return raw;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function asErrorRecord(error: unknown): Record<string, unknown> {
  if (!error || typeof error !== "object") {
    return {};
  }
  return error as Record<string, unknown>;
}

function isRetryable(error: unknown): boolean {
  const candidate = asErrorRecord(error);
  const status = typeof candidate.status === "number" ? candidate.status : null;
  const code = typeof candidate.code === "string" ? candidate.code.toLowerCase() : "";
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";

  if (status && RETRYABLE_STATUS_CODES.has(status)) {
    return true;
  }
  if (code === "etimedout" || code === "econnreset" || code === "econnrefused" || code === "eai_again") {
    return true;
  }
  return (
    message.includes("timeout") ||
    message.includes("temporarily unavailable") ||
    message.includes("rate limit") ||
    message.includes("connection reset")
  );
}

export function getOpenAIClient(): OpenAI | null {
  const apiKey = getApiKey();
  if (!apiKey) {
    cachedApiKey = null;
    cachedClient = null;
    return null;
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new OpenAI({ apiKey });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

function getApiKey(): string | null {
  const value = process.env.OPENAI_API_KEY?.trim();
  if (!value || !value.length) {
    return null;
  }
  return value;
}

export function toResponseInput(messages: ResponseMessageInput[]) {
  return messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
}

function logUsage(tag: string, response: any) {
  const usage = response?.usage;
  if (!usage) {
    return;
  }
  console.info("openai_usage", {
    tag,
    responseId: response?.id ?? null,
    model: response?.model ?? null,
    inputTokens: usage.input_tokens ?? null,
    outputTokens: usage.output_tokens ?? null,
    totalTokens: usage.total_tokens ?? null,
  });
}

export function getResponseOutputText(response: any): string {
  const direct = typeof response?.output_text === "string" ? response.output_text.trim() : "";
  if (direct.length > 0) {
    return direct;
  }

  const output = Array.isArray(response?.output) ? response.output : [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    if ((item as any).type !== "message") continue;
    const content = Array.isArray((item as any).content) ? (item as any).content : [];
    const textParts = content
      .filter((part: any) => part?.type === "output_text" && typeof part.text === "string")
      .map((part: any) => part.text.trim())
      .filter((part: string) => part.length > 0);
    if (textParts.length > 0) {
      return textParts.join("\n");
    }
  }
  return "";
}

export function parseResponseJson<T>(response: any): T | null {
  const raw = getResponseOutputText(response);
  if (!raw.length) {
    return null;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function extractFunctionToolCalls(response: any): Array<{ name: string; arguments: Record<string, unknown> | null }> {
  const output = Array.isArray(response?.output) ? response.output : [];
  const calls: Array<{ name: string; arguments: Record<string, unknown> | null }> = [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    if ((item as any).type !== "function_call") continue;
    const name = typeof (item as any).name === "string" ? (item as any).name : "";
    if (!name.length) continue;
    const rawArguments = typeof (item as any).arguments === "string" ? (item as any).arguments : "";
    if (!rawArguments.length) {
      calls.push({ name, arguments: null });
      continue;
    }
    try {
      calls.push({ name, arguments: JSON.parse(rawArguments) as Record<string, unknown> });
    } catch {
      calls.push({ name, arguments: null });
    }
  }
  return calls;
}

export async function createResponse(args: CreateResponseArgs): Promise<any> {
  const client = getOpenAIClient();
  if (!client) {
    throw new Error("OPENAI_API_KEY is not set.");
  }

  const retryMax = getRetryMax();
  const retryBaseMs = getRetryBaseMs();

  let attempt = 0;
  for (;;) {
    try {
      const response = await client.responses.create({
        model: args.model,
        input: args.input as any,
        instructions: args.instructions ?? undefined,
        temperature: args.temperature,
        max_output_tokens: args.maxOutputTokens,
        tools: args.tools as any,
        tool_choice: args.toolChoice as any,
        user: args.user,
        metadata: args.metadata,
        text: args.jsonSchema
          ? {
              format: {
                type: "json_schema",
                name: args.jsonSchema.name,
                schema: args.jsonSchema.schema,
                strict: args.jsonSchema.strict ?? true,
              },
            }
          : undefined,
      } as any);
      logUsage(args.tag, response);
      return response;
    } catch (error) {
      if (attempt >= retryMax || !isRetryable(error)) {
        throw error;
      }
      const backoff = retryBaseMs * 2 ** attempt;
      attempt += 1;
      await sleep(backoff);
    }
  }
}

type StreamResponseArgs = Omit<CreateResponseArgs, "jsonSchema"> & {
  onTextDelta?: (delta: string) => void;
};

export async function streamResponse(args: StreamResponseArgs): Promise<{ response: any; outputText: string }> {
  const client = getOpenAIClient();
  if (!client) {
    throw new Error("OPENAI_API_KEY is not set.");
  }

  const stream = client.responses.stream({
    model: args.model,
    input: args.input as any,
    instructions: args.instructions ?? undefined,
    temperature: args.temperature,
    max_output_tokens: args.maxOutputTokens,
    tools: args.tools as any,
    tool_choice: args.toolChoice as any,
    user: args.user,
    metadata: args.metadata,
  } as any);

  let textBuffer = "";
  stream.on("response.output_text.delta", (event: any) => {
    const delta = typeof event?.delta === "string" ? event.delta : "";
    if (!delta.length) return;
    textBuffer += delta;
    if (args.onTextDelta) {
      args.onTextDelta(delta);
    }
  });

  const response = await stream.finalResponse();
  logUsage(args.tag, response);
  const outputText = textBuffer.length > 0 ? textBuffer : getResponseOutputText(response);
  return { response, outputText };
}
