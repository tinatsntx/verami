import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { DashboardMatchPlan } from '../../api/dashboard';
import { buildDateDayModel } from '../../lib/dateDayJourney';
import { DateDayCard } from './DateDayCard';

function buildPlan(overrides: Partial<DashboardMatchPlan> = {}): DashboardMatchPlan {
  return {
    id: 'plan-1',
    status: 'confirmed',
    activity: 'Coffee',
    venue: 'Bishop Arts',
    startsAt: '2030-04-20T18:00:00.000Z',
    updatedAt: '2030-04-19T18:00:00.000Z',
    isPast: false,
    currentUserFeedback: null,
    viewerResponse: null,
    viewerDayOf: {
      status: 'day_of_check_in_needed',
      viewedAt: null,
      kind: null,
      signaledAt: null,
      needsCheckIn: true,
      needsRecovery: false,
    },
    viewerOutcomeResolution: null,
    viewerNextStep: null,
    nextStepAlignment: null,
    ...overrides,
  };
}

describe('DateDayCard', () => {
  it('shows same-day actions and saves the chosen signal', async () => {
    const onViewed = vi.fn();
    const onSignal = vi.fn();
    const model = buildDateDayModel({ partnerName: 'Ari', plan: buildPlan() });

    render(<DateDayCard model={model!} onViewed={onViewed} onSignal={onSignal} />);

    expect(screen.getByText('Same-day check-in is due with Ari')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'I reviewed the date-day check-in' }));
    expect(onViewed).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /Still on/i }));
    expect(onSignal).toHaveBeenCalledWith('still_on');
  });
});
