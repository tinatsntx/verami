import { describe, expect, it } from 'vitest';

import { normalizeOperatorDraftProvenance } from './conciergeActionLog';

describe('operator draft provenance', () => {
  it('records followed draft-family recommendations without override reasons', () => {
    expect(
      normalizeOperatorDraftProvenance({
        suggestedPromptFamily: 'momentum_nudge',
        suggestedDraftPosture: 'soft_scaffold',
        chosenPromptFamily: 'momentum_nudge',
      }),
    ).toEqual({
      suggestedPromptFamily: 'momentum_nudge',
      suggestedDraftPosture: 'soft_scaffold',
      chosenPromptFamily: 'momentum_nudge',
      followedSuggestedFamily: true,
      overrideReason: null,
    });
  });

  it('bounds override reasons and defaults missing override reasons to other', () => {
    expect(
      normalizeOperatorDraftProvenance({
        suggestedPromptFamily: 'day_of_help',
        suggestedDraftPosture: 'clarify_or_hold',
        chosenPromptFamily: 'momentum_nudge',
        overrideReason: 'not_in_allowlist',
      }),
    ).toEqual({
      suggestedPromptFamily: 'day_of_help',
      suggestedDraftPosture: 'clarify_or_hold',
      chosenPromptFamily: 'momentum_nudge',
      followedSuggestedFamily: false,
      overrideReason: 'other',
    });
  });

  it('drops empty or malformed provenance payloads', () => {
    expect(normalizeOperatorDraftProvenance(null)).toBeNull();
    expect(normalizeOperatorDraftProvenance({ chosenPromptFamily: '../unsafe' })).toBeNull();
  });
});
