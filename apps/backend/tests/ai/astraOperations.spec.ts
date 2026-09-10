import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('openai', () => ({
  default: class {
    responses = { create };
  },
}));
import { runOperation } from '../../../../scripts/astra/operations';
import { OPERATIONS, type Operation } from '../../../../scripts/astra/gates';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('OPENAI_API_KEY', 'test-key');
  vi.stubEnv('OPENAI_RETRY_MAX', '0');
  vi.stubEnv('CHEMISTRY_V2_PROVIDER', 'openai');
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
const slot = {
  day: 'Sat',
  window: '1-3 pm',
  vibe: 'coffee',
  area: 'Austin',
  why: 'Shared afternoon availability',
};
const outputs: Record<Operation, unknown> = {
  dashboard_concierge: {
    assistantText: 'Here are two invitations.',
    suggestions: ['Coffee on Saturday?', 'Would you like to meet at a cafe?'],
  },
  concierge_chat: 'What relationship intent would you like to share?',
  extract_snapshot: {
    valuesMap: {
      intent: null,
      dealbreakers: [],
      distance_km: null,
      age_range: { min: null, max: null },
      lifestyle: { smoking: null, drinking: null },
      family: { wants_kids: null },
      faith_values_edge: null,
      availability: [],
      budget: null,
      safety_prefs: [],
    },
    preferences: { must_haves: [], nice_to_haves: [] },
    notes: '',
  },
  profile_story: { summary: 'Alex enjoys coffee and live music.', tagline: null },
  why_this_could_work: 'You both enjoy cooking. Would you like to discuss a favorite recipe?',
  first_message_openers: {
    openers: [
      'What do you enjoy cooking?',
      'What is your favorite cafe?',
      'Have you tried a new recipe lately?',
    ],
  },
  draft_intro_plan: {
    opener: 'Would you like coffee?',
    plan: { day: 'Sat', window: '1-3 pm', vibe: 'coffee', area: 'Austin' },
  },
  calendar_suggest: { suggestions: [slot, { ...slot, day: 'Sun' }] },
  photo_analyze: {
    hair_color: null,
    hair_length: null,
    glasses: null,
    beard: null,
    smile: null,
    dominant_colors: [],
  },
  chemistry_v2_visual_profile: {
    confidence: 0.3,
    authenticity: { suspectedHeavyFiltering: false, confidencePenalty: null },
    visualAttraction: null,
    styleTrendFit: null,
    premiumPolishCues: null,
    bodyPresentation: null,
  },
};
describe('evaluation adapters call real production operations', () => {
  it.each(Object.keys(OPERATIONS) as Operation[])(
    'validates and records %s with an explicit output cap',
    async (operation) => {
      const output = outputs[operation];
      create.mockResolvedValue({
        status: 'completed',
        output_text: typeof output === 'string' ? output : JSON.stringify(output),
        usage: { input_tokens: 100, output_tokens: 50 },
      });
      await runOperation(operation, 0, 'data:image/png;base64,synthetic');
      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          max_output_tokens: operation === 'dashboard_concierge' ? 1024 : 4096,
          service_tier: 'default',
        }),
        expect.anything(),
      );
      expect(console.info).toHaveBeenCalledWith(
        'openai_workflow',
        expect.objectContaining({ tag: operation, source: 'model', reason: null }),
      );
    },
  );
});
