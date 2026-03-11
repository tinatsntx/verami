import { getResponseOutputText } from "../src/openaiClient";

// Mock the openai client
jest.mock("openai", () => {
  return jest.fn().mockImplementation(() => {
    return {
      responses: {
        create: jest.fn(),
      },
    };
  });
});

describe("openaiClient", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe("getOpenAIClient", () => {
    it("should throw if OPENAI_API_KEY is missing", () => {
      delete process.env.OPENAI_API_KEY;

      const freshGetClientIsolated = require("../src/openaiClient").getOpenAIClient;

      expect(() => freshGetClientIsolated()).toThrow("OPENAI_API_KEY is not set; cannot call LLM.");
    });

    it("should return cached client on subsequent calls", () => {
      jest.resetModules();
      process.env.OPENAI_API_KEY = "test-key";
      const freshGetClient = require("../src/openaiClient").getOpenAIClient;
      const freshOpenAI = require("openai");

      const client1 = freshGetClient();
      const client2 = freshGetClient();

      expect(client1).toBe(client2); // Same instance
      expect(freshOpenAI).toHaveBeenCalledTimes(1);
      expect(freshOpenAI).toHaveBeenCalledWith({ apiKey: "test-key" });
    });
  });

  describe("getResponseOutputText", () => {
    it("should return direct output_text if present", () => {
      const response = { output_text: " direct text " };
      expect(getResponseOutputText(response)).toBe("direct text");
    });

    it("should return empty string if direct output_text is empty spaces", () => {
      const response = { output_text: "   " };
      expect(getResponseOutputText(response)).toBe("");
    });

    it("should return text from nested output array with message type", () => {
      const response = {
        output: [
          {
            type: "message",
            content: [
              { type: "output_text", text: "part 1 " },
              { type: "other", text: "ignore me" },
              { type: "output_text", text: " part 2" },
            ],
          },
        ],
      };
      expect(getResponseOutputText(response)).toBe("part 1\npart 2");
    });

    it("should ignore invalid or empty output structures", () => {
      expect(getResponseOutputText(null)).toBe("");
      expect(getResponseOutputText({})).toBe("");
      expect(getResponseOutputText({ output: "not-array" })).toBe("");
      expect(getResponseOutputText({ output: [{ type: "other" }] })).toBe("");
      expect(getResponseOutputText({ output: [null, undefined, 42] })).toBe("");
    });
  });

  describe("createJsonResponse", () => {
    let freshModule: any;
    let mockCreate: jest.Mock;
    let originalConsoleInfo: typeof console.info;

    beforeEach(() => {
      jest.resetModules();
      process.env.OPENAI_API_KEY = "test-key";
      jest.useFakeTimers();

      freshModule = require("../src/openaiClient");
      const client = freshModule.getOpenAIClient();
      mockCreate = client.responses.create as jest.Mock;

      originalConsoleInfo = console.info;
      console.info = jest.fn();
    });

    afterEach(() => {
      jest.useRealTimers();
      console.info = originalConsoleInfo;
    });

    it("should call OpenAI and return response, logging usage", async () => {
      const mockResponse = {
        id: "req-123",
        model: "test-model",
        usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
      };
      mockCreate.mockResolvedValueOnce(mockResponse);

      const promise = freshModule.createJsonResponse({
        tag: "test-tag",
        model: "test-model",
        input: [{ role: "user", content: "hello" }],
        schemaName: "testSchema",
        schema: { type: "object" },
        temperature: 0.5,
      });

      const result = await promise;
      expect(result).toBe(mockResponse);
      expect(mockCreate).toHaveBeenCalledWith({
        model: "test-model",
        input: [{ role: "user", content: "hello" }],
        temperature: 0.5,
        text: {
          format: {
            type: "json_schema",
            name: "testSchema",
            schema: { type: "object" },
            strict: true,
          },
        },
      });
      expect(console.info).toHaveBeenCalledWith("openai_usage", {
        tag: "test-tag",
        responseId: "req-123",
        model: "test-model",
        inputTokens: 10,
        outputTokens: 20,
        totalTokens: 30,
      });
    });

    it("should retry on retryable errors (e.g. 429 rate limit)", async () => {
      process.env.OPENAI_RETRY_MAX = "3";
      process.env.OPENAI_RETRY_BASE_MS = "10";

      const retryableError = new Error("Rate limit exceeded");
      (retryableError as any).status = 429;

      const successResponse = { id: "req-success" };

      mockCreate
        .mockRejectedValueOnce(retryableError)
        .mockRejectedValueOnce(retryableError)
        .mockResolvedValueOnce(successResponse);

      const promise = freshModule.createJsonResponse({
        tag: "retry-test",
        model: "test-model",
        input: [],
        schemaName: "schema",
        schema: {},
      });

      // Need to await next microtask then advance timers
      for (let i = 0; i < 2; i++) {
        await Promise.resolve(); // allow the catch block to run
        await Promise.resolve();
        jest.runOnlyPendingTimers();
      }

      const result = await promise;
      expect(result).toBe(successResponse);
      expect(mockCreate).toHaveBeenCalledTimes(3);
    });

    it("should throw after exceeding max retries", async () => {
      process.env.OPENAI_RETRY_MAX = "2";
      process.env.OPENAI_RETRY_BASE_MS = "10";

      const retryableError = new Error("timeout");

      mockCreate.mockRejectedValue(retryableError);

      const promise = freshModule.createJsonResponse({
        tag: "retry-fail",
        model: "test-model",
        input: [],
        schemaName: "schema",
        schema: {},
      });

      for (let i = 0; i < 3; i++) {
        await Promise.resolve();
        await Promise.resolve();
        jest.runOnlyPendingTimers();
      }

      await expect(promise).rejects.toThrow("timeout");
      expect(mockCreate).toHaveBeenCalledTimes(3);
    });

    it("should throw immediately on non-retryable error", async () => {
      const nonRetryableError = new Error("Bad Request");
      (nonRetryableError as any).status = 400;

      mockCreate.mockRejectedValue(nonRetryableError);

      const promise = freshModule.createJsonResponse({
        tag: "non-retryable",
        model: "test-model",
        input: [],
        schemaName: "schema",
        schema: {},
      });

      await expect(promise).rejects.toThrow("Bad Request");
      expect(mockCreate).toHaveBeenCalledTimes(1);
    });

    it("should handle econnreset network error as retryable", async () => {
      process.env.OPENAI_RETRY_MAX = "1";

      const networkError = new Error("Socket error");
      (networkError as any).code = "ECONNRESET";

      mockCreate
        .mockRejectedValueOnce(networkError)
        .mockResolvedValueOnce({ id: "success" });

      const promise = freshModule.createJsonResponse({
        tag: "network-error",
        model: "test-model",
        input: [],
        schemaName: "schema",
        schema: {},
      });

      await Promise.resolve();
      await Promise.resolve();
      jest.runOnlyPendingTimers();

      const result = await promise;
      expect(result).toEqual({ id: "success" });
      expect(mockCreate).toHaveBeenCalledTimes(2);
    });

    it("should default custom env parameters when they are invalid", async () => {
      process.env.OPENAI_RETRY_MAX = "invalid";
      process.env.OPENAI_RETRY_BASE_MS = "invalid";

      const error = new Error("timeout");
      mockCreate
        .mockRejectedValueOnce(error) // wait base_ms * 2^0 = 250
        .mockRejectedValueOnce(error) // wait base_ms * 2^1 = 500
        .mockResolvedValueOnce({ ok: true });

      const promise = freshModule.createJsonResponse({
        tag: "test", model: "model", input: [], schemaName: "s", schema: {}
      });

      await Promise.resolve();
      await Promise.resolve();
      jest.runOnlyPendingTimers(); // Advance first timeout

      await Promise.resolve();
      await Promise.resolve();
      jest.runOnlyPendingTimers(); // Advance second timeout

      const res = await promise;
      expect(res).toEqual({ ok: true });
      expect(mockCreate).toHaveBeenCalledTimes(3);
    });
  });
});
