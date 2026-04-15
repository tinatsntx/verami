import { Queue } from "bullmq";
import { getRedis } from "./redis";

let defaultQueue: Queue | null = null;

export function getDefaultQueue(): Queue {
  if (!defaultQueue) {
    defaultQueue = new Queue("verami-default", {
      connection: getRedis()
    });
  }
  return defaultQueue;
}
