import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import type { DashboardMatchPlan } from '../../api/dashboard';
import { buildMatchOutcomeModel } from '../../lib/planJourney';
import { MatchOutcomeCard } from './MatchOutcomeCard';

function buildPlan(overrides: Partial<DashboardMatchPlan> = {}): DashboardMatchPlan {
  return {
    id: 'plan-1',
    status: 'confirmed',
    activity: 'Coffee',
    venue: 'Bishop Arts',
    startsAt: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
    isPast: true,
    currentUserFeedback: null,
    viewerResponse: null,
    viewerDayOf: {
      status: 'post_plan_reflection_ready',
      viewedAt: null,
      kind: null,
      signaledAt: null,
      needsCheckIn: false,
      needsRecovery: false,
    },
    viewerOutcomeResolution: null,
    viewerNextStep: null,
    nextStepAlignment: null,
    ...overrides,
  };
}

describe('MatchOutcomeCard', () => {
  it('renders private outcome memory and concierge quick starts for a cooled post-plan thread', async () => {
    const model = buildMatchOutcomeModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      plan: buildPlan(),
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
        lastActivityAt: new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString(),
      },
    });

    const onQuickStart = vi.fn();

    render(
      <MemoryRouter>
        <MatchOutcomeCard model={model!} onQuickStart={onQuickStart} />
      </MemoryRouter>,
    );

    expect(screen.getByText('What we learned')).toBeInTheDocument();
    expect(screen.getAllByText('Momentum cooled').length).toBeGreaterThan(0);
    expect(screen.getByText('Private signal summary')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Revive it carefully' }));

    expect(onQuickStart).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'revive_after_plan' }),
    );
  });

  it('shows the member private note when a reflection is already saved', () => {
    const model = buildMatchOutcomeModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      plan: buildPlan({
        startsAt: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
        currentUserFeedback: {
          id: 'feedback-1',
          submittedAt: new Date().toISOString(),
          followUpInterest: 'maybe',
          connection: 3,
          logistics: 4,
          feltSafe: 5,
          notes: 'I am open if the next step feels clearer.',
        },
      }),
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
        lastActivityAt: new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString(),
      },
    });

    render(
      <MemoryRouter>
        <MatchOutcomeCard model={model!} showPrimaryAction={false} />
      </MemoryRouter>,
    );

    expect(screen.getByText('Your private note')).toBeInTheDocument();
    expect(screen.getByText('I am open if the next step feels clearer.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open messages' })).not.toBeInTheDocument();
  });
});
