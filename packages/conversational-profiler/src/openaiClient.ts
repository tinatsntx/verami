import OpenAI from "openai";

const DEFAULT_RETRY_MAX = 2;
const DEFAULT_RETRY_BASE_MS = 250;
const RETRYABLE_STATUS_CODES = new Set([408, 409, 429, 500, 502, 503, 504]);

let cachedClient: OpenAI | null = null;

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

export function getOpenAIClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not set; cannot call LLM.");
  }

  if (!cachedClient) {
    cachedClient = new OpenAI({ apiKey });
  }
  return cachedClient;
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

type CreateJsonResponseArgs = {
  tag: string;
  model: string;
  input: Array<{ role: "system" | "user" | "assistant"; content: string }>;
  schemaName: string;
  schema: Record<string, unknown>;
  temperature?: number;
};

export async function createJsonResponse(args: CreateJsonResponseArgs): Promise<any> {
  const client = getOpenAIClient();
  const retryMax = getRetryMax();
  const retryBaseMs = getRetryBaseMs();

  let attempt = 0;
  for (;;) {
    try {
      const response = await client.responses.create({
        model: args.model,
        input: args.input,
        temperature: args.temperature ?? 0,
        text: {
          format: {
            type: "json_schema",
            name: args.schemaName,
            schema: args.schema,
            strict: true,
          },
        },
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
