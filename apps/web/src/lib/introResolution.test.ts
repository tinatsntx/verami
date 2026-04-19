import { describe, expect, it } from 'vitest';

import type { DashboardWarmIntroPacket } from '../api/dashboard';
import {
  buildIntroResolutionConciergePrompt,
  buildIntroResolutionModel,
} from './introResolution';

function buildPacket(
  resolution: DashboardWarmIntroPacket['resolution'],
): DashboardWarmIntroPacket {
  return {
    id: 'warm-intro-1',
    status: 'ready',
    audience: 'both',
    headline: 'Warm intro headline',
    whyThisCouldWork: ['Shared values'],
    conversationStarter: 'Ask about an easy neighborhood spot.',
    goodNextStep: 'Keep the opener simple and public.',
    safetyNote: 'Keep the first plan public.',
    updatedAt: '2026-04-19T18:00:00.000Z',
    viewerState: {
      lifecycleStatus: 'intro_response_needed',
      viewedAt: '2026-04-19T18:05:00.000Z',
      responseIntent: null,
      respondedAt: null,
    },
    resolution,
  };
}

describe('introResolution helpers', () => {
  it('treats opener-ready intros as a first-move assist state', () => {
    const packet = buildPacket({
      status: 'opener_ready',
      waitingOn: 'none',
      otherMemberResponded: true,
      otherMemberViewedAt: '2026-04-19T18:04:00.000Z',
      otherMemberRespondedAt: '2026-04-19T18:05:00.000Z',
      mutualInterest: true,
      openerReady: true,
      openerSentOrChatStarted: false,
      viewerAskedForHelp: false,
      closedReason: null,
      conversationStartedAt: null,
      lastMessageAt: null,
    });

    const model = buildIntroResolutionModel(packet, { partnerName: 'Ari' });
    const prompt = buildIntroResolutionConciergePrompt(packet, { partnerName: 'Ari' });

    expect(model.badgeLabel).toBe('Opener ready');
    expect(model.summary).toContain('Mutual interest');
    expect(prompt).toEqual({
      mode: 'comms',
      prompt:
        'Help me write the first opener to Ari now that mutual interest is on file. Keep it warm, simple, and easy to answer.',
    });
  });

  it('gives a distinct help-requested model and concierge prompt', () => {
    const packet = buildPacket({
      status: 'intro_help_requested',
      waitingOn: 'none',
      otherMemberResponded: false,
      otherMemberViewedAt: null,
      otherMemberRespondedAt: null,
      mutualInterest: false,
      openerReady: false,
      openerSentOrChatStarted: false,
      viewerAskedForHelp: true,
      closedReason: null,
      conversationStartedAt: null,
      lastMessageAt: null,
    });

    const model = buildIntroResolutionModel(packet, { partnerName: 'Jordan' });
    const prompt = buildIntroResolutionConciergePrompt(packet, { partnerName: 'Jordan' });

    expect(model.badgeLabel).toBe('Concierge help requested');
    expect(model.title).toContain('Jordan');
    expect(prompt?.prompt).toContain('Help me open with Jordan');
  });

  it('marks chat-started intros as follow-up territory instead of opener drafting', () => {
    const packet = buildPacket({
      status: 'opener_sent_or_chat_started',
      waitingOn: 'none',
      otherMemberResponded: true,
      otherMemberViewedAt: '2026-04-19T18:04:00.000Z',
      otherMemberRespondedAt: '2026-04-19T18:05:00.000Z',
      mutualInterest: true,
      openerReady: true,
      openerSentOrChatStarted: true,
      viewerAskedForHelp: false,
      closedReason: null,
      conversationStartedAt: '2026-04-19T18:06:00.000Z',
      lastMessageAt: '2026-04-19T18:06:00.000Z',
    });

    const model = buildIntroResolutionModel(packet, { partnerName: 'Ari' });
    const prompt = buildIntroResolutionConciergePrompt(packet, { partnerName: 'Ari' });

    expect(model.badgeLabel).toBe('Chat started');
    expect(model.summary).toContain('real opener or chat thread');
    expect(prompt?.prompt).toContain('build on the opening move');
  });
});
