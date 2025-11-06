import pino from "pino";
import { getRedis } from "../lib/redis";

const logger = pino({ name: "verami-cache" });

const feedCacheKey = (userId: string) => `feed:${userId}`;

export async function invalidateFeedCacheForUser(userId: string) {
  try {
    const client = getRedis();
    await client.del(feedCacheKey(userId));
  } catch (error) {
    logger.warn({ error, userId }, "failed to invalidate feed cache");
  }
}
