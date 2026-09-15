import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../prismaClient';
import { describeDb } from '../testUtils/describeDb';
import { assertJourneyTestDatabase } from '../testUtils/assertJourneyTestDatabase';
import { createPublisherLockClient, publishBatch } from './domainEventPublisher';

describeDb('event publisher session ownership', () => {
  let owner: PrismaClient;
  let competitor: PrismaClient;
  beforeAll(() => {
    assertJourneyTestDatabase();
    owner = createPublisherLockClient();
    competitor = createPublisherLockClient();
  });
  afterAll(async () => {
    await Promise.all([owner?.$disconnect(), competitor?.$disconnect()]);
  });

  it('keeps lock queries on one physical connection under concurrent work', async () => {
    const [first, second] = await Promise.all([
      owner.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid FROM pg_sleep(0.05)`,
      owner.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`,
    ]);
    expect(first[0].pid).toBe(second[0].pid);
  });

  it('excludes a second publisher only while the first batch is running', async () => {
    let entered!: () => void;
    let finish!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const count = vi.fn(async () => {
      entered();
      await pending;
      return 0;
    });
    const db = { domainEvent: { count } } as unknown as PrismaClient;
    const first = publishBatch({ db, lockDb: owner });
    await started;
    try {
      expect((await publishBatch({ db, lockDb: competitor })).locked).toBe(false);
      expect(count).toHaveBeenCalledTimes(1);
    } finally {
      finish();
      await first;
    }
    expect((await publishBatch({ db, lockDb: competitor })).locked).toBe(true);
    expect(count).toHaveBeenCalledTimes(2);
  });

  it('releases ownership after a database failure so retries can proceed', async () => {
    const count = vi.fn().mockRejectedValueOnce(new Error('interrupted read')).mockResolvedValue(0);
    const db = { domainEvent: { count } } as unknown as PrismaClient;
    await expect(publishBatch({ db, lockDb: owner })).rejects.toThrow('interrupted read');
    expect((await publishBatch({ db, lockDb: competitor })).locked).toBe(true);
  });
});
