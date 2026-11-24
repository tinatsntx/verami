import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NativeSignInPage, nativeCallback, nativeSignInParameters } from './NativeSignInPage';
const mocks = vi.hoisted(() => ({
  session: null as { user: { email: string } } | null,
  post: vi.fn(),
}));
vi.mock('../../hooks/useAuthSession', () => ({
  useAuthSession: () => ({ session: mocks.session, loading: false }),
}));
vi.mock('../../api/http', () => ({ postJSON: mocks.post }));
const challenge = 'a'.repeat(43),
  state = 'b'.repeat(43);
const query = `?challenge=${challenge}&state=${state}`;
function page(search = query) {
  render(
    <MemoryRouter initialEntries={[`/native/sign-in${search}`]}>
      <NativeSignInPage />
    </MemoryRouter>,
  );
}
describe('native sign-in bridge', () => {
  it('keeps staging callbacks separate and rejects arbitrary callback schemes', () => {
    const value = 'a'.repeat(43);
    expect(nativeCallback(value, value, 'verami-staging')).toBe(
      `verami-staging://auth/callback?code=${value}&state=${value}`,
    );
    expect(() => nativeCallback(value, value, 'https')).toThrow();
    expect(() => nativeCallback(value, value, 'other-app')).toThrow();
  });
  beforeEach(() => {
    mocks.session = null;
    mocks.post.mockReset();
  });
  it('rejects duplicate or malformed challenges and state', () => {
    expect(nativeSignInParameters(query)).toEqual({ challenge, state });
    for (const input of [
      '',
      query + `&state=${state}`,
      query + `&challenge=${challenge}`,
      '?challenge=bad&state=bad',
    ])
      expect(nativeSignInParameters(input)).toBeNull();
  });
  it('uses a fixed callback with opaque values only', () => {
    expect(nativeCallback(challenge, state)).toBe(
      `verami://auth/callback?code=${challenge}&state=${state}`,
    );
    expect(() => nativeCallback('https://example.com', state)).toThrow();
  });
  it('preserves the pending handoff through sign-in', () => {
    page();
    expect(screen.getByRole('link', { name: 'Sign in to Verami' })).toHaveAttribute(
      'href',
      `/login?callbackUrl=${encodeURIComponent(`/native/sign-in${query}`)}`,
    );
    expect(mocks.post).not.toHaveBeenCalled();
  });
  it('requires a deliberate continue action and gives a retryable error', async () => {
    mocks.session = { user: { email: 'member@example.com' } };
    mocks.post.mockRejectedValue(new Error('offline'));
    page();
    expect(mocks.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Continue in Verami' }));
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith('/v1/auth/native/grant', { challenge }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('try again');
  });
  it('never offers sign-in for an invalid handoff', () => {
    page('?state=bad');
    expect(screen.queryByRole('link')).toBeNull();
    expect(mocks.post).not.toHaveBeenCalled();
  });
});
