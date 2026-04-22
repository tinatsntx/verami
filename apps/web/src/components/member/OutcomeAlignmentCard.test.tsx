import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { OutcomeAlignmentCard } from './OutcomeAlignmentCard';

describe('OutcomeAlignmentCard', () => {
  it('renders aligned second-date guidance with the primary CTA', () => {
    render(
      <MemoryRouter>
        <OutcomeAlignmentCard
          model={{
            state: 'mutual_second_date_ready',
            label: 'Mutual Second Date Ready',
            title: 'Both sides are open to another date',
            summary:
              'The private follow-through loop now shows clear mutual openness. Keep the next move simple, specific, and easy to answer.',
            recommendedAction:
              'Draft one low-pressure second-date message or ask concierge to help shape it.',
            notes: ['Coffee • Bishop Arts', 'Original plan: Sun, Apr 20, 6:00 PM'],
            primaryAction: {
              label: 'Draft second-date message',
              href: '/dashboard/messages?tab=concierge',
            },
            secondaryActions: [
              {
                label: 'Close gracefully',
                href: '/dashboard/messages?tab=concierge&close=1',
              },
            ],
            showSafetyReminder: false,
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('Mutual next-step guidance')).toBeInTheDocument();
    expect(screen.getByText('Both sides are open to another date')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Draft second-date message' })).toHaveAttribute(
      'href',
      '/dashboard/messages?tab=concierge',
    );
    expect(screen.getByText('Coffee • Bishop Arts')).toBeInTheDocument();
  });

  it('shows the support-first safety reminder when needed', () => {
    render(
      <MemoryRouter>
        <OutcomeAlignmentCard
          model={{
            state: 'safety_follow_up',
            label: 'Safety Follow Up',
            title: 'Keep the next step support-first',
            summary:
              'If anything felt off or unsafe, you do not need to keep engaging. Concierge can help you think through next steps without reviving the match.',
            recommendedAction:
              'Pause the thread and use concierge or support if you want help deciding what happens next.',
            notes: [],
            primaryAction: {
              label: 'Ask concierge for help',
              href: '/dashboard/messages?tab=concierge&safety=1',
            },
            secondaryActions: [],
            showSafetyReminder: true,
          }}
        />
      </MemoryRouter>,
    );

    expect(
      screen.getByText(
        'If anything felt off or unsafe, you do not need to keep engaging. Use concierge or support before you decide on any next move.',
      ),
    ).toBeInTheDocument();
  });
});
