import { getRedis } from "../lib/redis";
import { createLogger } from "../lib/logger";

const logger = createLogger("verami-cache");

const feedCacheKey = (userId: string) => `feed:${userId}`;

export async function invalidateFeedCacheForUser(userId: string) {
  try {
    const client = getRedis();
    await client.del(feedCacheKey(userId));
  } catch (error) {
    logger.warn({ error, userId }, "failed to invalidate feed cache");
  }
}
