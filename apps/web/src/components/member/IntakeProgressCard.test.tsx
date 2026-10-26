import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { IntakeProgressCard } from './IntakeProgressCard';
import { buildIntakeProgressModel } from '../../lib/memberJourney';

it('makes every roadmap step actionable and saves through the navigation handler', async () => {
  const onStepChange = vi.fn();
  render(<MemoryRouter><IntakeProgressCard model={buildIntakeProgressModel('dealbreakers')} onStepChange={onStepChange} /></MemoryRouter>);
  expect(screen.getAllByRole('link')).toHaveLength(9);
  const photos = screen.getByRole('link', { name: 'Open Photos & trust' });
  expect(photos).toHaveAttribute('href', '/intake/media');
  await userEvent.click(photos);
  expect(onStepChange).toHaveBeenCalledWith(expect.objectContaining({ id: 'media', path: '/intake/media' }));
  expect(screen.getByRole('link', { name: 'Open Boundaries' })).toHaveAttribute('aria-current', 'step');
  expect(screen.queryByText('Done')).not.toBeInTheDocument();
});
