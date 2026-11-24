import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ request: vi.fn(), read: vi.fn(), write: vi.fn() }));
vi.mock('./backendClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('./backendClient')>(),
  backendRequest: mocks.request,
}));
vi.mock('./intakeStorage', () => ({
  readLocalIntakeStatus: mocks.read,
  writeLocalIntakeStatus: mocks.write,
}));

import { fetchIntakeStatus } from './intakeStatus';

describe('intake progress request recovery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mocks.read.mockReturnValue(null);
  });
  afterEach(() => vi.useRealTimers());

  it('aborts a stalled lookup and falls back to onboarding without marking it complete', async () => {
    let signal!: AbortSignal;
    mocks.request.mockImplementation((_path, init) => new Promise((_resolve, reject) => {
      signal = init.signal;
      signal.addEventListener('abort', () => reject(new DOMException('Timed out', 'AbortError')));
    }));
    const pending = fetchIntakeStatus({ userId: 'member-1', email: 'member@example.com' });
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(pending).resolves.toMatchObject({ isComplete: false, nextStepPath: '/intake/account' });
    expect(signal.aborted).toBe(true);
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.read).toHaveBeenCalledWith('member-1', 'member@example.com');
  });

  it('keeps successful server progress and cancels the request deadline', async () => {
    let signal!: AbortSignal;
    mocks.request.mockImplementation(async (_path, init) => {
      signal = init.signal;
      return { progressPercent: 33, nextStepPath: '/intake/location', isComplete: false };
    });
    await expect(fetchIntakeStatus({ userId: 'member-1' })).resolves.toMatchObject({
      progressPercent: 33, nextStepPath: '/intake/location', isComplete: false,
    });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(signal.aborted).toBe(false);
    expect(mocks.write).toHaveBeenCalledWith(expect.objectContaining({ progressPercent: 33 }), 'member-1', undefined);
  });
});
