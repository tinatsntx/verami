import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { createEmptyDraft } from '../../../schemas/intake';
import { DealbreakersStep } from '../DealbreakersStep';

const mocks = vi.hoisted(() => ({ save: vi.fn(), navigate: vi.fn(), setStep: vi.fn() }));
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }));
vi.mock('../../../hooks/useIntakeWizard', () => ({ useIntakeWizard: () => ({
  draft: { ...createEmptyDraft(), dealbreakers: { lifestyle: { smoking: 'no', drinking: 'no', wantsKids: 'open' } } },
  updateDraft: vi.fn(), validateSection: () => true, setCurrentStep: mocks.setStep,
  saveDraft: mocks.save, saving: false, validationErrors: {}, fieldErrors: {},
}) }));

beforeEach(() => { vi.clearAllMocks(); mocks.save.mockResolvedValue(true); });

it('saves the destination and waits for the server before leaving Boundaries', async () => {
  let finish: (result: boolean) => void = () => undefined;
  mocks.save.mockImplementation(() => new Promise<boolean>((resolve) => { finish = resolve; }));
  render(<DealbreakersStep />);
  await userEvent.click(screen.getByRole('button', { name: 'Continue to Photos & trust' }));
  expect(mocks.save).toHaveBeenCalledWith({ currentStep: 'media' });
  expect(mocks.navigate).not.toHaveBeenCalled();
  finish(true);
  await waitFor(() => expect(mocks.navigate).toHaveBeenCalledWith('/intake/media'));
});

it('stays on Boundaries when saving fails', async () => {
  mocks.save.mockResolvedValue(false);
  render(<DealbreakersStep />);
  await userEvent.click(screen.getByRole('button', { name: 'Continue to Photos & trust' }));
  expect(mocks.navigate).not.toHaveBeenCalled();
  expect(mocks.setStep).not.toHaveBeenCalled();
});

it('confirms Save progress without advancing to another step', async () => {
  render(<DealbreakersStep />);
  await userEvent.click(screen.getByRole('button', { name: 'Save progress' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Progress saved');
  expect(mocks.navigate).not.toHaveBeenCalled();
});
