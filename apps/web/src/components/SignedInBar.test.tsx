import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { SignedInBar } from './SignedInBar';

const mocks = vi.hoisted(() => ({ signOut: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../hooks/useAuthSession', () => ({ useAuthSession: () => ({ session: { user: { email: 'synthetic@example.com' } }, signOut: mocks.signOut }) }));
beforeEach(() => vi.clearAllMocks());

it('waits for the draft save before signing out', async () => {
  let finish: (result: boolean) => void = () => undefined;
  const save = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
  render(<MemoryRouter><SignedInBar beforeSignOut={save} /></MemoryRouter>);
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(save).toHaveBeenCalledOnce();
  expect(mocks.signOut).not.toHaveBeenCalled();
  finish(true);
  await waitFor(() => expect(mocks.signOut).toHaveBeenCalledWith('/login'));
});

it('keeps unsaved work available after a save failure and still offers an explicit sign-out', async () => {
  render(<MemoryRouter><SignedInBar beforeSignOut={vi.fn().mockResolvedValue(false)} /></MemoryRouter>);
  await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved');
  expect(mocks.signOut).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Sign out without saving' }));
  expect(mocks.signOut).toHaveBeenCalledWith('/login');
});
