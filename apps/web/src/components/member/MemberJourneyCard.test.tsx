import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { buildStaticMemberJourney } from '../../lib/memberJourney';
import { MemberJourneyCard } from './MemberJourneyCard';

describe('MemberJourneyCard navigation', () => {
  it('opens the profile when the member taps its stage card', async () => {
    const user = userEvent.setup();
    const model = buildStaticMemberJourney({
      title: 'Member journey',
      summary: 'Your next steps',
      currentStepId: 'profile',
      attentionStepIds: ['profile'],
    });
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<MemberJourneyCard model={model} compact />} />
          <Route path="/dashboard/profile" element={<h1>Your profile</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click(screen.getByText('View all 6 stages'));
    const profile = screen.getByRole('link', { name: /Build your profile/ });
    expect(profile).toHaveAttribute('aria-current', 'step');
    expect(profile).toHaveTextContent('Action needed');
    await user.click(profile);
    expect(screen.getByRole('heading', { name: 'Your profile' })).toBeInTheDocument();
  });

  it('keeps the intake action and current stage anchored to the existing form', async () => {
    const user = userEvent.setup();
    const model = buildStaticMemberJourney({
      title: 'Member journey',
      summary: 'Your next steps',
      currentStepId: 'profile',
      stepHrefs: { profile: '#intake-form' },
      nextAction: {
        label: 'Continue filling out your profile',
        detail: 'Complete the form above.',
        href: '#intake-form',
      },
    });
    render(
      <MemoryRouter>
        <MemberJourneyCard model={model} compact />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Continue filling out your profile' })).toHaveAttribute(
      'href',
      '#intake-form',
    );
    expect(screen.getByText('Complete the form above.')).toBeVisible();
    await user.click(screen.getByText('View all 6 stages'));
    expect(screen.getByRole('link', { name: /Build your profile/ })).toHaveAttribute(
      'href',
      '#intake-form',
    );
    expect(screen.getByRole('link', { name: /Keep safety tools close/ })).toHaveAttribute(
      'href',
      '/dashboard/privacy',
    );
  });
});
