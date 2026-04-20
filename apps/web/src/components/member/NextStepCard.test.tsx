import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { NextStepAlignmentModel } from '../../lib/nextStepAlignment';
import { NextStepCard } from './NextStepCard';

const baseModel: NextStepAlignmentModel = {
  state: 'ready_for_second_date_proposal',
  label: 'Ready For Second Date Proposal',
  title: 'You are ready to shape a second-date ask',
  summary:
    'Your private next-step choice is on file, and the shared post-date signals support one low-pressure second-date proposal.',
  recommendedAction:
    'Keep the ask specific, public, and easy to answer. Concierge can help you word it without overcommitting.',
  notes: ['Coffee • Bishop Arts'],
  privateNote:
    'Private to you. This does not reveal the other member’s private answer and does not create a shared second-date agreement by itself.',
  currentIntent: null,
  canMarkViewed: true,
  canRespond: true,
  showSafetyReminder: false,
  primaryAction: {
    label: 'Draft second-date help',
    href: '/dashboard/messages?tab=concierge',
  },
  secondaryActions: [
    {
      label: 'Open messages',
      href: '/dashboard/messages?tab=matches&matchId=match-1',
    },
  ],
};

describe('NextStepCard', () => {
  it('saves viewed and response actions', async () => {
    const onViewed = vi.fn();
    const onRespond = vi.fn();

    render(<NextStepCard model={baseModel} onViewed={onViewed} onRespond={onRespond} />);

    await userEvent.click(screen.getByRole('button', { name: /reviewed the next-step loop/i }));
    expect(onViewed).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /help me plan a second date/i }));
    expect(onRespond).toHaveBeenCalledWith('help_me_plan_second_date');
  });

  it('keeps safety tools visible when the support-first path is active', () => {
    render(
      <NextStepCard
        model={{
          ...baseModel,
          state: 'safety_follow_up_active',
          label: 'Safety Follow Up Active',
          showSafetyReminder: true,
          primaryAction: {
            label: 'Ask concierge for help',
            href: '/dashboard/messages?tab=concierge',
          },
        }}
        reportBlockHref="/dashboard/messages?tab=matches&matchId=match-1"
      />,
    );

    expect(
      screen.getByText(/do not need to keep engaging just to create closure/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open safety tools' })).toHaveAttribute(
      'href',
      '/dashboard/messages?tab=matches&matchId=match-1',
    );
  });
});
