import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PreferencesPage } from './PreferencesPage';
import { UnsubscribePage } from './UnsubscribePage';
import {
  fetchEmailPreferences,
  saveEmailPreferences,
  unsubscribeEmail,
} from '../../api/emailPreferences';
const state = vi.hoisted(() => ({
  enabled: true,
  session: { user: { email: 'qa@example.com' } } as { user: { email: string } } | null,
}));
vi.mock('../../config/featureFlags', () => ({
  get FEATURE_EMAIL_PREFERENCES_ENABLED() {
    return state.enabled;
  },
}));
vi.mock('../../hooks/useAuthSession', () => ({
  useAuthSession: () => ({ session: state.session, loading: false }),
}));
vi.mock('../../api/emailPreferences', () => ({
  fetchEmailPreferences: vi.fn(),
  saveEmailPreferences: vi.fn(),
  unsubscribeEmail: vi.fn(),
}));
const initial = { launch: true, product: false, canSubscribe: true, updatedAt: null };
describe('communication preferences', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    state.enabled = true;
    state.session = { user: { email: 'qa@example.com' } };
    window.history.replaceState(null, '', '/');
    vi.mocked(fetchEmailPreferences).mockResolvedValue(initial);
  });
  const preferences = () =>
    render(
      <MemoryRouter>
        <PreferencesPage />
      </MemoryRouter>,
    );
  it('requires sign-in without suggesting a save', () => {
    state.session = null;
    preferences();
    expect(screen.getByRole('link', { name: 'Sign in to manage email' })).toHaveAttribute(
      'href',
      '/login?callbackUrl=%2Fpreferences',
    );
    expect(screen.queryByRole('button', { name: 'Save preferences' })).not.toBeInTheDocument();
    expect(fetchEmailPreferences).not.toHaveBeenCalled();
  });
  it('keeps controls gated while retaining support and SMS instructions', () => {
    state.enabled = false;
    preferences();
    expect(screen.getByText(/reply STOP/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(fetchEmailPreferences).not.toHaveBeenCalled();
  });
  it('loads persisted choices, supports keyboard editing, and waits for confirmed save', async () => {
    const user = userEvent.setup();
    let finish: (data: typeof initial) => void = () => undefined;
    vi.mocked(saveEmailPreferences).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    preferences();
    expect(await screen.findByRole('checkbox', { name: /launches near me/ })).toBeChecked();
    await user.tab(); // Brand link.
    await user.tab();
    expect(screen.getByRole('checkbox', { name: /launches near me/ })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('checkbox', { name: 'Product news and offers' })).toHaveFocus();
    await user.keyboard(' ');
    await user.tab();
    expect(screen.getByRole('button', { name: 'Save preferences' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.queryByText('Your email preferences are saved.')).not.toBeInTheDocument();
    expect(saveEmailPreferences).toHaveBeenCalledWith({ launch: true, product: true });
    finish({ ...initial, product: true });
    expect(await screen.findByText('Your email preferences are saved.')).toBeInTheDocument();
  });
  it('keeps failed saves editable and retries loading', async () => {
    vi.mocked(fetchEmailPreferences).mockRejectedValueOnce(new Error('offline'));
    preferences();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await screen.findByRole('checkbox', { name: /launches near me/ });
    vi.mocked(saveEmailPreferences).mockRejectedValue(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Save preferences' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('weren’t saved');
    expect(screen.queryByText('Your email preferences are saved.')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save preferences' })).toBeEnabled(),
    );
  });
  it('turns both categories off with one action', async () => {
    vi.mocked(saveEmailPreferences).mockResolvedValue({ ...initial, launch: false });
    preferences();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Unsubscribe from all optional emails' }),
    );
    expect(saveEmailPreferences).toHaveBeenCalledWith({ launch: false, product: false });
    await screen.findByText('Your email preferences are saved.');
  });
  it('never claims a generic page visit unsubscribed anyone', () => {
    render(
      <MemoryRouter>
        <UnsubscribePage />
      </MemoryRouter>,
    );
    expect(screen.getByText(/No subscription change has been made/)).toBeInTheDocument();
    expect(unsubscribeEmail).not.toHaveBeenCalled();
  });
  it('scrubs the link fragment, requires an action, and confirms only success', async () => {
    state.enabled = false;
    window.history.replaceState(null, '', '/unsubscribe#token=synthetic-token');
    vi.mocked(unsubscribeEmail).mockRejectedValueOnce(new Error('This link is invalid.'));
    render(
      <MemoryRouter>
        <UnsubscribePage />
      </MemoryRouter>,
    );
    expect(window.location.hash).toBe('');
    expect(unsubscribeEmail).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('invalid');
    vi.mocked(unsubscribeEmail).mockResolvedValue();
    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }));
    expect(await screen.findByRole('status')).toHaveTextContent('unsubscribed from all optional');
    expect(unsubscribeEmail).toHaveBeenLastCalledWith('synthetic-token', 'all');
  });
});
