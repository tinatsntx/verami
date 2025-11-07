import type { Queue } from "bullmq";
import { expireProxySessions } from "../services/proxyService";

const JOB_NAME = "proxySessionTTL";

export async function enqueueProxySessionJob(queue: Queue) {
  await queue.add(
    JOB_NAME,
    {},
    {
      jobId: JOB_NAME,
      repeat: { every: 15 * 60 * 1000 },
      removeOnComplete: 50,
      removeOnFail: 50
    }
  );
}

export async function processProxySessionJob(name: string) {
  if (name !== JOB_NAME) return;
  await expireProxySessions();
}
