import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { WarmIntroCard } from './WarmIntroCard';

describe('WarmIntroCard', () => {
  it('renders the member-safe warm intro packet, exposes response actions, and logs a view once per packet id', async () => {
    const onViewed = vi.fn().mockResolvedValue(undefined);
    const onRespond = vi.fn().mockResolvedValue(undefined);

    render(
      <WarmIntroCard
        packet={{
          id: 'warm-intro-1',
          status: 'ready',
          audience: 'both',
          headline: 'This match already has enough signal to feel easy to start.',
          whyThisCouldWork: [
            'Both members want low-pressure first plans.',
            'Their values overlap on consistency and kindness.',
          ],
          conversationStarter: 'Ask what a simple first date looks like this week.',
          goodNextStep: 'Keep it to one easy question and one public plan idea.',
          safetyNote: 'Keep the first plan public until details feel clear.',
          updatedAt: '2026-04-19T18:00:00.000Z',
          viewerState: {
            lifecycleStatus: 'intro_response_needed',
            viewedAt: '2026-04-19T18:01:00.000Z',
            responseIntent: null,
            respondedAt: null,
          },
          resolution: {
            status: 'intro_pending_response',
            waitingOn: 'viewer',
            otherMemberResponded: false,
            otherMemberViewedAt: null,
            otherMemberRespondedAt: null,
            mutualInterest: false,
            openerReady: false,
            openerSentOrChatStarted: false,
            viewerAskedForHelp: false,
            closedReason: null,
            conversationStartedAt: null,
            lastMessageAt: null,
          },
        }}
        partnerName="Ari"
        onViewed={onViewed}
        onRespond={onRespond}
        reportBlockHref="/dashboard/messages?tab=matches&matchId=match-1"
      />,
    );

    expect(screen.getByText('Curated guidance')).toBeInTheDocument();
    expect(screen.getByText('Choose your next step')).toBeInTheDocument();
    expect(screen.getByText('Why this could work')).toBeInTheDocument();
    expect(screen.getByText('A good first topic')).toBeInTheDocument();
    expect(screen.getByText('What to do next')).toBeInTheDocument();
    expect(screen.getByText('Safety note')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Interested' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Report or block this match' })).toBeInTheDocument();

    await waitFor(() => {
      expect(onViewed).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Help me open' }));
    expect(onRespond).toHaveBeenCalledWith('need_help');
  });
});
