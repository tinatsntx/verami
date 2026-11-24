import { publishMobileDomainEvent } from './mobileEvents';
import { PrismaClient, type DomainEvent } from '../prismaClient';

import { prisma } from '../db/prisma';
import { projectMatchMetricsEvent } from './matchMetricsProjector';

const LOCK_KEY = BigInt('7429180351');
const DEFAULT_INTERVAL_MS = 5000;
const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_MAX_ATTEMPTS = 5;
const MAX_ERROR_LENGTH = 500;

type PublishEventFn = (event: DomainEvent) => Promise<void>;

type PublishBatchOptions = {
  db?: PrismaClient;
  lockDb?: PrismaClient;
  publish?: PublishEventFn;
  now?: Date;
  batchSize?: number;
  maxAttempts?: number;
  useAdvisoryLock?: boolean;
};

type PublishBatchResult = {
  locked: boolean;
  unpublishedCount: number;
  fetchedCount: number;
  processedCount: number;
  publishedCount: number;
  failedCount: number;
  skippedCount: number;
};

function parseNumberEnv(
  name: string,
  fallback: number,
  min = 1,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw)) {
    return fallback;
  }
  return Math.min(Math.max(raw, min), max);
}

function backoffMs(attempts: number): number {
  if (attempts <= 0) return 0;
  const base = 1000;
  const delay = base * Math.pow(2, Math.max(0, attempts - 1));
  return Math.min(delay, 60_000);
}

function eligibleForRetry(
  event: Pick<DomainEvent, 'attempts' | 'lastAttemptAt'>,
  now: Date,
): boolean {
  if (!event.lastAttemptAt) return true;
  const elapsed = now.getTime() - event.lastAttemptAt.getTime();
  return elapsed >= backoffMs(event.attempts);
}

function formatError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (message.length <= MAX_ERROR_LENGTH) {
    return message;
  }
  return message.slice(0, MAX_ERROR_LENGTH);
}

async function tryAcquireLock(db: PrismaClient): Promise<boolean> {
  const rows = await db.$queryRaw<{ locked: boolean }[]>`
    SELECT pg_try_advisory_lock(${LOCK_KEY}) AS locked
  `;
  return rows?.[0]?.locked === true;
}

async function releaseLock(db: PrismaClient): Promise<void> {
  await db.$queryRaw`SELECT pg_advisory_unlock(${LOCK_KEY})`;
}

export function createPublisherLockClient(databaseURL = process.env.DATABASE_URL): PrismaClient {
  if (!databaseURL) throw new Error('DATABASE_URL is required for the event publisher lock');
  const url = new URL(databaseURL);
  // Session advisory locks must be released on the same physical connection.
  // Keep this client separate from concurrent publishing and other worker queries.
  url.searchParams.set('connection_limit', '1');
  return new PrismaClient({ datasources: { db: { url: url.toString() } } });
}

async function defaultPublish(event: DomainEvent): Promise<void> {
  await projectMatchMetricsEvent(event, { db: prisma });
  await publishMobileDomainEvent(event);
  console.info(
    JSON.stringify({
      event: 'domain_event.published',
      id: event.id,
      type: event.type,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
    }),
  );
}

export async function publishBatch(options: PublishBatchOptions = {}): Promise<PublishBatchResult> {
  if (options.useAdvisoryLock !== false) {
    if (options.db && !options.lockDb) {
      throw new Error('An injected publisher database requires its own dedicated lockDb');
    }
    const lockDb = options.lockDb ?? createPublisherLockClient();
    let locked = false;
    try {
      locked = await tryAcquireLock(lockDb);
      if (!locked) {
        console.info(JSON.stringify({ event: 'domain_events.publisher.lock_skipped' }));
        return {
          locked: false,
          unpublishedCount: 0,
          fetchedCount: 0,
          processedCount: 0,
          publishedCount: 0,
          failedCount: 0,
          skippedCount: 0,
        };
      }
      return await publishBatch({ ...options, useAdvisoryLock: false });
    } finally {
      try {
        if (locked) await releaseLock(lockDb);
      } finally {
        // Closing an owned session also releases its locks if publishing or unlock fails.
        if (!options.lockDb) await lockDb.$disconnect();
      }
    }
  }
  const db = options.db ?? prisma;
  const publish = options.publish ?? defaultPublish;
  const now = options.now ?? new Date();
  const batchSize =
    options.batchSize ?? parseNumberEnv('EVENTS_PUBLISHER_BATCH_SIZE', DEFAULT_BATCH_SIZE, 1, 500);
  const maxAttempts =
    options.maxAttempts ?? parseNumberEnv('MAX_ATTEMPTS', DEFAULT_MAX_ATTEMPTS, 1, 20);

  const result: PublishBatchResult = {
    locked: true,
    unpublishedCount: 0,
    fetchedCount: 0,
    processedCount: 0,
    publishedCount: 0,
    failedCount: 0,
    skippedCount: 0,
  };

  result.unpublishedCount = await db.domainEvent.count({ where: { publishedAt: null } });
  if (result.unpublishedCount === 0) {
    return result;
  }

  const candidates = await db.domainEvent.findMany({
    where: {
      publishedAt: null,
      attempts: { lt: maxAttempts },
    },
    orderBy: { createdAt: 'asc' },
    take: batchSize * 3,
  });

  const eligible = candidates.filter((event) => eligibleForRetry(event, now)).slice(0, batchSize);
  result.fetchedCount = eligible.length;
  if (eligible.length === 0) {
    result.skippedCount = candidates.length;
    return result;
  }

  const ids = eligible.map((event) => event.id);
  await db.domainEvent.updateMany({
    where: { id: { in: ids } },
    data: {
      attempts: { increment: 1 },
      lastAttemptAt: now,
    },
  });

  const outcomes = await Promise.allSettled(
    eligible.map(async (event) => {
      try {
        await publish(event);
        await db.domainEvent.update({
          where: { id: event.id },
          data: { publishedAt: now, lastError: null },
        });
        return true;
      } catch (error) {
        const errorMessage = formatError(error);
        await db.domainEvent.update({
          where: { id: event.id },
          data: { lastError: errorMessage },
        });
        console.warn(
          JSON.stringify({
            event: 'domain_events.publisher.failed',
            id: event.id,
            type: event.type,
            aggregateType: event.aggregateType,
            aggregateId: event.aggregateId,
            attempts: event.attempts + 1,
            error: errorMessage,
          }),
        );
        throw error;
      }
    }),
  );

  for (const outcome of outcomes) {
    result.processedCount += 1;
    if (outcome.status === 'fulfilled') {
      result.publishedCount += 1;
    } else {
      result.failedCount += 1;
    }
  }

  console.info(
    JSON.stringify({
      event: 'domain_events.publisher.batch',
      unpublishedCount: result.unpublishedCount,
      fetchedCount: result.fetchedCount,
      processedCount: result.processedCount,
      publishedCount: result.publishedCount,
      failedCount: result.failedCount,
      skippedCount: result.skippedCount,
    }),
  );

  return result;
}

export function domainEventPublisherEnabled(
  envValue = process.env.EVENTS_PUBLISHER_ENABLED,
): boolean {
  return envValue !== '0';
}

export function startDomainEventPublisher(): { stop: () => void } {
  if (!domainEventPublisherEnabled()) {
    console.info(JSON.stringify({ event: 'domain_events.publisher.disabled' }));
    return {
      stop: () => undefined,
    };
  }

  const intervalMs = parseNumberEnv(
    'EVENTS_PUBLISHER_INTERVAL_MS',
    DEFAULT_INTERVAL_MS,
    1000,
    300_000,
  );
  const lockDb = createPublisherLockClient();
  let inFlight = false;
  let stopped = false;

  const disconnectLock = async () => {
    try {
      await lockDb.$disconnect();
    } catch (error) {
      console.error('[domain-events] publisher lock disconnect failed', error);
    }
  };

  const tick = async () => {
    if (inFlight || stopped) return;
    inFlight = true;
    try {
      // Reuse one dedicated client across ticks. Constructing Prisma engines
      // every few seconds can grow native memory even after disconnecting them.
      await publishBatch({ lockDb });
    } catch (error) {
      console.error('[domain-events] publisher tick failed', error);
      // Drop the session after failures, including an unsuccessful unlock.
      // The same client reconnects on the next tick without allocating a new engine.
      await disconnectLock();
    } finally {
      inFlight = false;
      if (stopped) await disconnectLock();
    }
  };

  void tick();
  const timer = setInterval(tick, intervalMs);

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      // An active batch must retain its lock until publishing has finished.
      if (!inFlight) void disconnectLock();
    },
  };
}
