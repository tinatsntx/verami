import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DashboardMatchPlan } from '../../api/dashboard';
import { MatchPlanCard } from './MatchPlanCard';
import { buildMatchPlanModel } from '../../lib/planJourney';

function buildPlan(overrides: Partial<DashboardMatchPlan> = {}): DashboardMatchPlan {
  return {
    id: 'plan-1',
    status: 'confirmed',
    activity: 'Coffee',
    venue: 'Bishop Arts',
    startsAt: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
    isPast: false,
    currentUserFeedback: null,
    viewerResponse: null,
    viewerDayOf: {
      status: 'plan_upcoming',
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

describe('MatchPlanCard', () => {
  beforeEach(() => {
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  it('renders personal calendar helpers for an upcoming plan', async () => {
    const model = buildMatchPlanModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      plan: buildPlan(),
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
      },
    });

    render(
      <MemoryRouter>
        <MatchPlanCard model={model} />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Add calendar reminder' })).toHaveAttribute(
      'href',
      expect.stringContaining('calendar.google.com'),
    );
    expect(screen.getByRole('link', { name: 'Download .ics' })).toHaveAttribute(
      'download',
      'verami-plan-ari.ics',
    );

    await userEvent.click(screen.getByRole('button', { name: 'Copy plan details' }));

    expect(navigator.clipboard.writeText).toHaveBeenCalled();
    expect(await screen.findByText('Plan details copied.')).toBeInTheDocument();
  });

  it('lets a member hide and reopen a private check-in locally', async () => {
    const model = buildMatchPlanModel({
      partnerName: 'Ari',
      matchId: 'match-1',
      plan: buildPlan({
        startsAt: new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString(),
        isPast: true,
      }),
      thread: {
        status: 'chat_open',
        introWindowClosed: false,
        planningEligible: true,
      },
    });

    render(
      <MemoryRouter>
        <MatchPlanCard model={model} onSubmitFeedback={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.getByText('Private check-in')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remind me later' }));
    expect(
      await screen.findByText(/This prompt is hidden on this device for now/i),
    ).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Open check-in' }));
    expect(await screen.findByRole('button', { name: 'Submit check-in' })).toBeInTheDocument();
  });
});
