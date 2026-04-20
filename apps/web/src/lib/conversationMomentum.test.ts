import { describe, expect, it } from 'vitest';

import { buildConversationMomentumModel } from './conversationMomentum';

describe('buildConversationMomentumModel', () => {
  it('treats a live no-message thread as opener ready', () => {
    const model = buildConversationMomentumModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      conversation: {
        status: 'chat_open',
        createdAt: new Date().toISOString(),
        chatOpenedAt: new Date().toISOString(),
        introWindowClosed: false,
        unread: false,
        lastMessageAt: null,
        lastMessageIsYou: null,
        messageCount: 0,
        viewerMessageCount: 0,
        otherMemberMessageCount: 0,
      },
      warmIntro: {
        openerReady: true,
      },
    });

    expect(model.state).toBe('opener_ready');
    expect(model.quickStarts.map((item) => item.key)).toContain('draft_opener');
    expect(model.flags).toContain('concierge_help_recommended');
  });

  it('marks a fresh incoming message as reply received', () => {
    const model = buildConversationMomentumModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      conversation: {
        status: 'chat_open',
        createdAt: new Date().toISOString(),
        chatOpenedAt: new Date().toISOString(),
        introWindowClosed: false,
        unread: true,
        lastMessageAt: new Date().toISOString(),
        lastMessageIsYou: false,
        messageCount: 1,
        viewerMessageCount: 0,
        otherMemberMessageCount: 1,
      },
    });

    expect(model.state).toBe('reply_received');
    expect(model.flags).toContain('your_turn_to_reply');
    expect(model.summary).toContain('Ari');
  });

  it('marks a cooling one-sided thread as momentum at risk', () => {
    const model = buildConversationMomentumModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      conversation: {
        status: 'chat_open',
        createdAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
        chatOpenedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
        introWindowClosed: false,
        unread: false,
        lastMessageAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
        lastMessageIsYou: true,
        messageCount: 1,
        viewerMessageCount: 1,
        otherMemberMessageCount: 0,
      },
    });

    expect(model.state).toBe('momentum_at_risk');
    expect(model.flags).toContain('awaiting_other_person');
    expect(model.flags).toContain('safe_to_nudge');
  });

  it('marks a stale reciprocal thread as re-engagement ready', () => {
    const stale = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString();
    const model = buildConversationMomentumModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      conversation: {
        status: 'chat_open',
        createdAt: stale,
        chatOpenedAt: stale,
        introWindowClosed: false,
        unread: false,
        lastMessageAt: stale,
        lastMessageIsYou: false,
        messageCount: 6,
        viewerMessageCount: 3,
        otherMemberMessageCount: 3,
      },
    });

    expect(model.state).toBe('reengagement_ready');
    expect(model.quickStarts.map((item) => item.key)).toContain('gentle_reopen');
  });

  it('surfaces planning-ready once the exchange is reciprocal and substantial', () => {
    const model = buildConversationMomentumModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      conversation: {
        status: 'chat_open',
        createdAt: new Date().toISOString(),
        chatOpenedAt: new Date().toISOString(),
        introWindowClosed: false,
        unread: false,
        lastMessageAt: new Date().toISOString(),
        lastMessageIsYou: false,
        messageCount: 4,
        viewerMessageCount: 2,
        otherMemberMessageCount: 2,
      },
    });

    expect(model.state).toBe('planning_ready');
    expect(model.flags).toContain('plan_path_available');
    expect(model.quickStarts.map((item) => item.key)).toContain('move_into_plan');
  });
});
