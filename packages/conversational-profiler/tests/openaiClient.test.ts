import { getResponseOutputText } from '../src/openaiClient';

// We need to mock OpenAI and its methods
jest.mock('openai', () => {
  return jest.fn().mockImplementation(() => {
    return {
      responses: {
        create: jest.fn(),
      },
    };
  });
});

describe('openaiClient', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('getOpenAIClient', () => {
    beforeEach(() => {
      jest.resetModules();
    });

    it('throws an error if OPENAI_API_KEY is not set', async () => {
      const { getOpenAIClient } = await import('../src/openaiClient');
      delete process.env.OPENAI_API_KEY;
      expect(() => getOpenAIClient()).toThrow('OPENAI_API_KEY is not set; cannot call LLM.');
    });

    it('returns an OpenAI instance and caches it when OPENAI_API_KEY is set', async () => {
      const { getOpenAIClient } = await import('../src/openaiClient');
      process.env.OPENAI_API_KEY = 'test-key';

      const client1 = getOpenAIClient();
      expect(client1).toBeDefined();

      // We can't easily assert on OpenAI mock here because resetting modules gets us a new copy
      // of the mocked module, but we can verify it returns the same instance.
      const client2 = getOpenAIClient();
      expect(client2).toBe(client1);
    });
  });

  describe('getResponseOutputText', () => {
    it('returns direct output_text if it is a non-empty string', () => {
      const response = { output_text: ' direct text ' };
      expect(getResponseOutputText(response)).toBe('direct text');
    });

    it('extracts text from the nested output array when direct output_text is empty or not string', () => {
      const response = {
        output: [
          {
            type: 'message',
            content: [
              { type: 'output_text', text: ' part 1 ' },
              { type: 'image_url', url: '...' }, // should be ignored
              { type: 'output_text', text: ' part 2 ' },
            ],
          },
          { type: 'not_message' }, // should be ignored
          {
            type: 'message',
            content: [
              { type: 'output_text', text: ' part 3 ' }, // currently only picks first valid message's text parts based on logic
            ],
          },
        ],
      };
      // Note: the loop currently returns as soon as it finds textParts.length > 0 in one item
      expect(getResponseOutputText(response)).toBe('part 1\npart 2\npart 3');
    });

    it('returns an empty string if no valid text is found', () => {
      expect(getResponseOutputText(null)).toBe('');
      expect(getResponseOutputText({})).toBe('');
      expect(getResponseOutputText({ output: [] })).toBe('');
      expect(getResponseOutputText({ output: [{ type: 'message', content: [] }] })).toBe('');
    });
  });

  describe('createJsonResponse', () => {
    let originalConsoleInfo: any;

    beforeEach(() => {
      originalConsoleInfo = console.info;
      console.info = jest.fn();
      jest.resetModules();
    });

    afterEach(() => {
      console.info = originalConsoleInfo;
    });

    it('calls client.responses.create successfully and logs usage', async () => {
      process.env.OPENAI_API_KEY = 'test-key';
      const { createJsonResponse, getOpenAIClient } = await import('../src/openaiClient');

      const client = getOpenAIClient();
      const mockResponse = {
        id: 'res-1',
        model: 'test-model',
        usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
        output_text: '{}',
      };

      (client.responses.create as jest.Mock).mockResolvedValueOnce(mockResponse);

      const args = {
        tag: 'test-tag',
        model: 'test-model',
        input: [{ role: 'user' as const, content: 'hello' }],
        schemaName: 'testSchema',
        schema: { type: 'object' },
      };

      const result = await createJsonResponse(args);
      expect(result).toBe(mockResponse);
      expect(client.responses.create).toHaveBeenCalledWith(
        {
          model: 'test-model',
          input: args.input,
          service_tier: 'default',
          max_output_tokens: undefined,
          reasoning: undefined,
          store: false,
          text: {
            format: {
              type: 'json_schema',
              name: 'testSchema',
              schema: { type: 'object' },
              strict: true,
            },
          },
        },
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(console.info).toHaveBeenCalledWith(
        'openai_request',
        expect.objectContaining({
          tag: 'test-tag',
          model: 'test-model',
          inputTokens: 10,
          outputTokens: 20,
          outcome: 'completed',
          attempts: 1,
        }),
      );
    });

    it('retries on retryable errors and succeeds', async () => {
      process.env.OPENAI_API_KEY = 'test-key';
      process.env.OPENAI_RETRY_MAX = '2';
      process.env.OPENAI_RETRY_BASE_MS = '10'; // Faster tests
      const { createJsonResponse, getOpenAIClient } = await import('../src/openaiClient');

      const client = getOpenAIClient();
      const mockResponse = { id: 'res-2', output_text: '{}' };

      // Fail twice with 429, then succeed
      (client.responses.create as jest.Mock)
        .mockRejectedValueOnce({ status: 429 })
        .mockRejectedValueOnce({ code: 'ETIMEDOUT' })
        .mockResolvedValueOnce(mockResponse);

      const args = {
        tag: 'test-retry',
        model: 'test-model',
        input: [],
        schemaName: 'testSchema',
        schema: {},
      };

      const result = await createJsonResponse(args);
      expect(result).toBe(mockResponse);
      expect(client.responses.create).toHaveBeenCalledTimes(3);
    });

    it('throws without retrying for non-retryable errors', async () => {
      process.env.OPENAI_API_KEY = 'test-key';
      process.env.OPENAI_RETRY_MAX = '2';
      const { createJsonResponse, getOpenAIClient } = await import('../src/openaiClient');

      const client = getOpenAIClient();
      const error = new Error('Bad Request');
      (error as any).status = 400; // Not in RETRYABLE_STATUS_CODES

      (client.responses.create as jest.Mock).mockRejectedValueOnce(error);

      const args = {
        tag: 'test-non-retryable',
        model: 'm',
        input: [],
        schemaName: 's',
        schema: {},
      };

      await expect(createJsonResponse(args)).rejects.toThrow('Bad Request');
      expect(client.responses.create).toHaveBeenCalledTimes(1); // No retries
    });

    it('throws if max retries exceeded', async () => {
      process.env.OPENAI_API_KEY = 'test-key';
      process.env.OPENAI_RETRY_MAX = '1';
      process.env.OPENAI_RETRY_BASE_MS = '10';
      const { createJsonResponse, getOpenAIClient } = await import('../src/openaiClient');

      const client = getOpenAIClient();
      const error = new Error('Rate limit');
      (error as any).status = 429;

      (client.responses.create as jest.Mock)
        .mockRejectedValueOnce(error)
        .mockRejectedValueOnce(error);

      const args = { tag: 'test-max-retries', model: 'm', input: [], schemaName: 's', schema: {} };

      await expect(createJsonResponse(args)).rejects.toThrow('Rate limit');
      // 1 initial attempt + 1 retry (because max is 1) = 2 attempts total
      expect(client.responses.create).toHaveBeenCalledTimes(2);
    });
  });
});
