import { describe, expect, it } from 'vitest';

import {
  buildWarmIntroResponseModel,
  formatWarmIntroResponseIntent,
} from './warmIntro';
import type { DashboardWarmIntroPacket } from '../api/dashboard';

function buildPacket(
  lifecycleStatus: DashboardWarmIntroPacket['viewerState']['lifecycleStatus'],
  responseIntent: DashboardWarmIntroPacket['viewerState']['responseIntent'] = null,
): DashboardWarmIntroPacket {
  return {
    id: 'warm-intro-1',
    status: 'ready',
    audience: 'both',
    headline: 'Easy opener available.',
    whyThisCouldWork: ['Shared values'],
    conversationStarter: 'Ask about a favorite neighborhood spot.',
    goodNextStep: 'Offer one easy public plan idea.',
    safetyNote: 'Keep first plans public.',
    updatedAt: '2026-04-19T18:00:00.000Z',
    viewerState: {
      lifecycleStatus,
      viewedAt: lifecycleStatus === 'intro_pending_view' ? null : '2026-04-19T18:05:00.000Z',
      responseIntent,
      respondedAt: responseIntent ? '2026-04-19T18:06:00.000Z' : null,
    },
  };
}

describe('warmIntro helpers', () => {
  it('formats response intents with member-safe labels', () => {
    expect(formatWarmIntroResponseIntent('interested')).toBe('Interested');
    expect(formatWarmIntroResponseIntent('need_help')).toBe('Help me open');
    expect(formatWarmIntroResponseIntent('not_now')).toBe('Not now');
    expect(formatWarmIntroResponseIntent('pass')).toBe('Passed');
    expect(formatWarmIntroResponseIntent(null)).toBeNull();
  });

  it('marks viewed but unanswered intros as response-needed', () => {
    const model = buildWarmIntroResponseModel(buildPacket('intro_response_needed'), {
      partnerName: 'Ari',
    });

    expect(model.badgeLabel).toBe('Choose your next step');
    expect(model.canRespond).toBe(true);
    expect(model.summary).toContain('Ari');
  });

  it('treats interested intros as positive but no longer unanswered', () => {
    const model = buildWarmIntroResponseModel(buildPacket('intro_interested', 'interested'), {
      partnerName: 'Jordan',
    });

    expect(model.tone).toBe('positive');
    expect(model.canRespond).toBe(false);
    expect(model.responseLabel).toBe('Interested');
  });

  it('keeps not-now and pass states understandable without hiding the next choice', () => {
    const notNow = buildWarmIntroResponseModel(buildPacket('intro_not_now', 'not_now'));
    const passed = buildWarmIntroResponseModel(buildPacket('intro_pass', 'pass'));

    expect(notNow.canRespond).toBe(true);
    expect(notNow.badgeLabel).toBe('Revisit later');
    expect(passed.canRespond).toBe(true);
    expect(passed.badgeLabel).toBe('Passed');
  });
});
