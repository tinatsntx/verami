import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mockCreate = vi.fn();

vi.mock('openai', () => {
  return {
    default: class {
      responses = {
        create: mockCreate,
      };
    },
  };
});

import { reRankWithPersona } from '../../src/match/reRanker';
import type { MatchAnalysis, MatchContext } from '../../src/match/matchingEngine';

const baseContext: MatchContext = {
  interests: ['hiking'],
  values: ['curiosity'],
  availability: ['Weekends'],
  lifestyle: { smoking: 'no', drinking: 'sometimes', wantsKids: 'open' },
};

const baseAnalysis: MatchAnalysis = {
  candidate: {
    id: 'candidate-1',
    name: 'Alex',
    interests: ['hiking'],
    values: ['adventure'],
    availability: ['Weekends'],
  } as any,
  score: 82,
  features: {
    interestOverlap: ['hiking'],
    availabilityOverlap: ['Weekends'],
    lifestyleAlignment: [],
    lifestyleDifferences: [],
  },
  breakdown: {
    interestRatio: 0.6,
    availabilityRatio: 0.5,
    lifestyleAffinity: 0.4,
    distanceKm: null,
  },
};

const originalApiKey = process.env.OPENAI_API_KEY;

describe('reRankWithPersona', () => {
  it.each([
    '{}',
    '{"items":[],"narrative":null}',
    '{"items":[{"id":"unknown","score":0.5}],"narrative":null}',
  ])('rejects unusable reranker output instead of reporting model success', async (output_text) => {
    process.env.OPENAI_API_KEY = 'test-key';
    mockCreate.mockResolvedValue({ output_text });
    expect(
      await reRankWithPersona({ seeker: { context: baseContext }, analyses: [baseAnalysis] }),
    ).toBeNull();
  });
  beforeEach(() => {
    mockCreate.mockReset();
    if (originalApiKey) {
      process.env.OPENAI_API_KEY = originalApiKey;
    } else {
      delete process.env.OPENAI_API_KEY;
    }
  });

  afterAll(() => {
    if (originalApiKey) {
      process.env.OPENAI_API_KEY = originalApiKey;
    } else {
      delete process.env.OPENAI_API_KEY;
    }
  });

  it('returns null when API key is missing', async () => {
    delete process.env.OPENAI_API_KEY;

    const result = await reRankWithPersona({
      seeker: { context: baseContext },
      analyses: [baseAnalysis],
    });

    expect(result).toBeNull();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('parses persona output and clamps scores', async () => {
    process.env.OPENAI_API_KEY = 'test-key';

    mockCreate.mockResolvedValue({
      output_text: JSON.stringify({
        items: [
          {
            id: 'candidate-1',
            score: 2,
            reasons: [' because we both hike ', 'because we both hike'],
            conflicts: [123, null, ''],
          },
        ],
        narrative: 'This feels like a bright possibility.',
      }),
      output: [
        {
          type: 'message',
          content: [],
        },
      ],
    });

    const result = await reRankWithPersona({
      seeker: { context: baseContext },
      analyses: [baseAnalysis],
    });

    expect(result).not.toBeNull();
    expect(result?.items).toHaveLength(1);
    const [item] = result!.items;
    expect(item.score).toBe(1);
    expect(item.reasons).toEqual(['because we both hike']);
    expect(item.conflicts).toEqual([]);
    expect(result?.narrative).toBe('This feels like a bright possibility.');

    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.objectContaining({
          format: expect.objectContaining({
            type: 'json_schema',
          }),
        }),
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    const schema = mockCreate.mock.calls[0][0].text.format.schema;
    expect(schema.required).toEqual(['items', 'narrative']);
    expect(schema.properties.items.items.required).toEqual(['id', 'score', 'reasons', 'conflicts']);
    expect(mockCreate.mock.calls[0][0].max_output_tokens).toBeGreaterThan(240);
    expect(mockCreate.mock.calls[0][0]).not.toHaveProperty('temperature');
  });
});
