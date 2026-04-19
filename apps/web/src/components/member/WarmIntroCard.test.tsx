import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { WarmIntroCard } from './WarmIntroCard';

describe('WarmIntroCard', () => {
  it('renders the member-safe warm intro packet and logs a view once per packet id', async () => {
    const onViewed = vi.fn().mockResolvedValue(undefined);

    render(
      <WarmIntroCard
        packet={{
          id: 'warm-intro-1',
          headline: 'This match already has enough signal to feel easy to start.',
          whyThisCouldWork: [
            'Both members want low-pressure first plans.',
            'Their values overlap on consistency and kindness.',
          ],
          conversationStarter: 'Ask what a simple first date looks like this week.',
          goodNextStep: 'Keep it to one easy question and one public plan idea.',
          safetyNote: 'Keep the first plan public until details feel clear.',
          updatedAt: '2026-04-19T18:00:00.000Z',
        }}
        onViewed={onViewed}
      />,
    );

    expect(screen.getByText('Curated guidance')).toBeInTheDocument();
    expect(screen.getByText('Why this could work')).toBeInTheDocument();
    expect(screen.getByText('A good first topic')).toBeInTheDocument();
    expect(screen.getByText('What to do next')).toBeInTheDocument();
    expect(screen.getByText('Safety note')).toBeInTheDocument();

    await waitFor(() => {
      expect(onViewed).toHaveBeenCalledTimes(1);
    });
  });
});
