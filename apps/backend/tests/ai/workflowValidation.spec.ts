import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('openai', () => ({
  default: class {
    responses = { create };
  },
}));
import {
  conciergeChat,
  extractSnapshotFromTranscript,
  firstMessageOpeners,
  draftIntroPlan,
  whyThisCouldWork,
} from '../../src/ai/openai';
import { analyzePhotoTags } from '../../src/ai/photoTags';
import { pickCalendarSuggestions } from '../../src/ai/calendarSuggestions';
import {
  DEFAULT_CHEMISTRY_V2_MODULES,
  generateChemistryInsightsV2,
} from '../../src/services/chemistryV2';

const photo = {
  hair_color: null,
  hair_length: null,
  glasses: null,
  beard: null,
  smile: null,
  dominant_colors: ['#123abc'],
};
const snapshot = {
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
};
const slot = {
  day: 'Sat',
  window: '6-8 pm',
  vibe: 'coffee',
  area: 'Austin',
  why: 'Shared availability',
};
const calendar = {
  base: slot,
  yourWindows: [],
  theirWindows: [],
  candidates: [slot, { ...slot, day: 'Sun' }],
};
function answer(value: unknown) {
  create.mockResolvedValue({ status: 'completed', output_text: JSON.stringify(value) });
}
function outcome(tag: string, source: string, reason: string | null) {
  expect(console.info).toHaveBeenCalledWith(
    'openai_workflow',
    expect.objectContaining({ tag, source, reason }),
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('OPENAI_API_KEY', 'test-key');
  vi.stubEnv('OPENAI_RETRY_MAX', '0');
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('validated member workflow outcomes', () => {
  it.each([
    {},
    { raw: 'private@example.test' },
    { ...snapshot, valuesMap: { ...snapshot.valuesMap, distance_km: 'unknown' } },
  ])('rejects malformed snapshots without returning raw provider content', async (value) => {
    answer(value);
    const result = await extractSnapshotFromTranscript('synthetic transcript');
    expect(result).toMatchObject({ valuesMap: { intent: null }, preferences: { must_haves: [] } });
    expect(result).not.toHaveProperty('raw');
    outcome('extract_snapshot', 'fallback', 'invalid_output');
    expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain(
      'private@example.test',
    );
  });
  it('accepts complete snapshots containing explicit unknown values', async () => {
    answer(snapshot);
    expect(await extractSnapshotFromTranscript('synthetic')).toEqual(snapshot);
    outcome('extract_snapshot', 'model', null);
  });
  it.each([
    {},
    { ...photo, hair_color: 'race inference' },
    { ...photo, dominant_colors: ['red'] },
    { ...photo, diagnosis: 'private' },
    { ...photo, smile: false },
  ])('rejects invalid photo tags atomically', async (value) => {
    answer(value);
    await expect(analyzePhotoTags('https://example.test/synthetic.png')).rejects.toThrow(
      'invalid_output',
    );
    outcome('photo_analyze', 'error', 'invalid_output');
  });
  it('allows valid nullable photo attributes', async () => {
    answer(photo);
    expect(await analyzePhotoTags('https://example.test/synthetic.png')).toEqual(photo);
    outcome('photo_analyze', 'model', null);
  });
  it.each([
    { suggestions: [] },
    { suggestions: [slot, { ...slot, area: 'Changed area' }] },
    { suggestions: [slot, { ...slot, day: 'Someday' }] },
  ])('falls back for invalid calendar selections', async (value) => {
    answer(value);
    expect(await pickCalendarSuggestions(calendar)).toEqual(calendar.candidates);
    outcome('calendar_suggest', 'fallback', 'invalid_output');
  });
  it('does not call incomplete drafts valid output', async () => {
    answer({ openers: [''] });
    await firstMessageOpeners('Alex', 'Sam', 'Cooking');
    outcome('first_message_openers', 'fallback', 'invalid_output');
    answer({ opener: 'Hello', plan: {} });
    await draftIntroPlan('Austin', 'Alex', 'Sam', 'Cooking');
    outcome('draft_intro_plan', 'fallback', 'invalid_output');
  });
  it('records unavailable-provider fallbacks without sending requests', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');
    await conciergeChat('Intake', []);
    await extractSnapshotFromTranscript('synthetic');
    await firstMessageOpeners('Alex', 'Sam', 'Cooking');
    await draftIntroPlan('Austin', 'Alex', 'Sam', 'Cooking');
    await whyThisCouldWork({}, {});
    await pickCalendarSuggestions(calendar);
    expect(create).not.toHaveBeenCalled();
    for (const tag of [
      'concierge_chat',
      'extract_snapshot',
      'first_message_openers',
      'draft_intro_plan',
      'why_this_could_work',
      'calendar_suggest',
    ])
      outcome(tag, 'fallback', 'not_configured');
  });
  it('rejects malformed chemistry output before recording provider success', async () => {
    vi.stubEnv('CHEMISTRY_V2_PROVIDER', 'openai');
    answer({ confidence: 2, authenticity: { suspectedHeavyFiltering: false } });
    const result = await generateChemistryInsightsV2({
      modules: DEFAULT_CHEMISTRY_V2_MODULES,
      selectedPhotoIds: ['synthetic'],
      photos: [
        {
          id: 'synthetic',
          sourceValue: 'synthetic',
          tags: [],
          blurry: false,
          lowLight: false,
          brightness: 120,
          contrast: 25,
          saturation: 40,
          redMean: 120,
          greenMean: 120,
          blueMean: 120,
          faceCoverage: 0.2,
        },
      ],
      providerPhotos: [{ id: 'synthetic', imageDataUrl: 'data:image/png;base64,synthetic' }],
    });
    expect(result.provider).not.toBe('openai_visual_profile_v1');
    outcome('chemistry_v2_visual_profile', 'fallback', 'invalid_output');
    const schema = create.mock.calls[0][0].text.format.schema;
    expect(schema.required).toEqual(Object.keys(schema.properties));
    expect(schema.properties.authenticity.required).toContain('confidencePenalty');
    expect(schema.properties.visualAttraction.type).toContain('null');
  });
});
