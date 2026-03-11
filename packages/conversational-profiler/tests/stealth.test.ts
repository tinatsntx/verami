import { eligibleStealthQuestions, STEALTH_BANK } from '../src/stealth';
import type { Traits } from '../src/active';

describe('eligibleStealthQuestions', () => {
  test('returns all stealth questions when traits are empty or undefined', () => {
    // Empty traits means confidence is 0 (< 0.6) for all targets
    const traits = {} as unknown as Traits;
    const result = eligibleStealthQuestions(traits);

    expect(result.length).toBe(STEALTH_BANK.length);
    expect(result.map(q => q.id)).toEqual(STEALTH_BANK.map(q => q.id));

    // Check that output maps correctly (no targets array, just id and options)
    expect(result[0]).toHaveProperty('id');
    expect(result[0]).toHaveProperty('options');
    expect(result[0]).not.toHaveProperty('targets');
    expect(result[0].options[0]).toHaveProperty('id');
    expect(result[0].options[0]).toHaveProperty('label');
    expect(result[0].options[0]).toHaveProperty('prior');
    expect(result[0].options[0]).toHaveProperty('deltas');
  });

  test('filters out questions when all targets have confidence >= 0.6', () => {
    const traits = {
      date_style: { value: 'lowkey', confidence: 0.6 },
      tempo: { value: 'active', confidence: 0.7 }
    } as unknown as Traits;

    const result = eligibleStealthQuestions(traits);

    // All questions should be filtered out because their targets have confidence >= 0.6
    expect(result.length).toBe(0);
  });

  test('returns questions where at least one target has confidence < 0.6', () => {
    const traits = {
      date_style: { value: 'lowkey', confidence: 0.5 }, // < 0.6, so first_meet_style should be returned
      tempo: { value: 'active', confidence: 0.8 }       // >= 0.6, so weekend_tempo should be filtered out
    } as unknown as Traits;

    const result = eligibleStealthQuestions(traits);

    expect(result.length).toBe(1);
    expect(result[0].id).toBe('first_meet_style');
  });
});
