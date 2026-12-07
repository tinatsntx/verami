import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  create: vi.fn(), query: vi.fn(), disconnect: vi.fn(), count: vi.fn(),
}));
vi.mock('../prismaClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('../prismaClient')>(),
  PrismaClient: mocks.create,
}));
vi.mock('../db/prisma', () => ({ prisma: { domainEvent: { count: mocks.count } } }));

import { startDomainEventPublisher } from './domainEventPublisher';

describe('event publisher client lifecycle', () => {
  let publisher: ReturnType<typeof startDomainEventPublisher> | undefined;
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('DATABASE_URL', 'postgresql://unused/verami_test');
    vi.stubEnv('EVENTS_PUBLISHER_ENABLED', '1');
    vi.stubEnv('EVENTS_PUBLISHER_INTERVAL_MS', '1000');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.query.mockReset().mockResolvedValue([{ locked: true }]);
    mocks.disconnect.mockReset().mockResolvedValue(undefined);
    mocks.count.mockReset().mockResolvedValue(0);
    mocks.create.mockReset().mockImplementation(() => ({
      $queryRaw: mocks.query, $disconnect: mocks.disconnect,
    }));
  });
  afterEach(async () => {
    publisher?.stop();
    publisher = undefined;
    await Promise.resolve();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('reuses one database engine across repeated polling and disconnects when stopped', async () => {
    publisher = startDomainEventPublisher();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.count).toHaveBeenCalledTimes(61);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.disconnect).not.toHaveBeenCalled();
    publisher.stop();
    publisher.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.count).toHaveBeenCalledTimes(61);
    expect(mocks.disconnect).toHaveBeenCalledTimes(1);
  });

  it('retains ownership until an in-flight batch finishes after stop', async () => {
    let finish!: (count: number) => void;
    mocks.count.mockReturnValue(new Promise<number>((resolve) => { finish = resolve; }));
    publisher = startDomainEventPublisher();
    await vi.advanceTimersByTimeAsync(0);
    publisher.stop();
    expect(mocks.disconnect).not.toHaveBeenCalled();
    finish(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(mocks.disconnect).toHaveBeenCalledTimes(1);
    expect(mocks.count).toHaveBeenCalledTimes(1);
  });

  it('resets a failed lock session and recovers with the same client on the next tick', async () => {
    mocks.query.mockResolvedValueOnce([{ locked: true }]).mockRejectedValueOnce(new Error('unlock interrupted'));
    publisher = startDomainEventPublisher();
    await vi.advanceTimersByTimeAsync(0);
    expect(mocks.disconnect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(mocks.count).toHaveBeenCalledTimes(2);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
});
