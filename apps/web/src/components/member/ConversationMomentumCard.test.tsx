import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { ConversationMomentumCard } from './ConversationMomentumCard';
import { buildConversationMomentumModel } from '../../lib/conversationMomentum';

describe('ConversationMomentumCard', () => {
  it('renders momentum guidance and quick starts', async () => {
    const onQuickStart = vi.fn();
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

    render(
      <MemoryRouter>
        <ConversationMomentumCard model={model} onQuickStart={onQuickStart} />
      </MemoryRouter>,
    );

    expect(screen.getByText('Conversation momentum')).toBeInTheDocument();
    expect(screen.getByText('Reply received')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open messages' })).toHaveAttribute(
      'href',
      '/dashboard/messages?tab=matches&matchId=match-1',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Draft a reply' }));
    expect(onQuickStart).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'draft_reply', mode: 'comms' }),
    );
  });
});
