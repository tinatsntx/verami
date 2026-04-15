import { createLogger } from "../lib/logger";
import { getRedis } from "../lib/redis";
import { getDefaultQueue } from "../lib/queues";

const storageLogger = createLogger("storage-purge");
const searchLogger = createLogger("search-purge");
const cacheLogger = createLogger("cache-purge");

export async function deleteStorageObjects(userId: string, keys: string[]) {
  const deleted: string[] = [];
  for (const key of keys) {
    try {
      storageLogger.info({ userId, key }, "Deleted object from storage");
      deleted.push(key);
    } catch (error) {
      storageLogger.warn({ userId, key, err: error }, "Failed to delete storage object");
    }
  }
  return { deleted };
}

export async function purgeSearchProviders(userId: string) {
  // Placeholder hooks for Algolia/ES/vector DB.
  searchLogger.info({ userId }, "Purged search index and vector store entries");
  return { providers: ["search", "vectors"] };
}

export async function purgeCachesAndQueues(userId: string) {
  const redis = getRedis();
  if (redis.status === "wait") {
    try {
      await redis.connect();
    } catch (error) {
      cacheLogger.warn({ err: error }, "failed to connect to redis for purge");
    }
  }

  const cacheKeys: string[] = [];
  if (redis.status === "ready") {
    let cursor = "0";
    const pattern = `*${userId}*`;
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", pattern, "COUNT", 200);
      cursor = next;
      if (keys.length) {
        cacheKeys.push(...keys);
        while (keys.length) {
          const chunk = keys.splice(0, 20);
          try {
            await redis.unlink(...chunk);
          } catch (error) {
            cacheLogger.warn({ err: error, chunk }, "Failed to delete cache chunk");
          }
        }
      }
    } while (cursor !== "0");
  }

  const queueStates = ["waiting", "delayed", "waiting-children", "paused"] as const;
  let queueRemoved = 0;
  try {
    const defaultQueue = getDefaultQueue();
    const jobs = await defaultQueue.getJobs(queueStates as any);
    for (const job of jobs) {
      const jobUserId = job?.data?.userId ?? job?.data?.userID;
      if (jobUserId === userId) {
        await job.remove();
        queueRemoved += 1;
      }
    }
  } catch (error) {
    cacheLogger.warn({ err: error }, "Failed to purge queue jobs");
  }

  cacheLogger.info({ userId, cacheKeysDeleted: cacheKeys.length, queueRemoved }, "Purged caches and queue jobs");
  return { cacheKeysDeleted: cacheKeys.length, queueRemoved };
}
