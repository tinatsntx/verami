import { Queue } from "bullmq";
import { getRedis } from "./redis";

const connection = getRedis();

export const defaultQueue = new Queue("verami-default", {
  connection
});
