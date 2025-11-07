import type { Queue } from "bullmq";
import { pruneExpiredVerificationCaptures } from "../services/verificationService";

const JOB_NAME = "verificationTTLReaper";

export async function enqueueVerificationTtlJob(queue: Queue) {
  await queue.add(
    JOB_NAME,
    {},
    {
      jobId: JOB_NAME,
      repeat: { every: 60 * 60 * 1000 },
      removeOnComplete: 50,
      removeOnFail: 50
    }
  );
}

export async function processVerificationTtlJob(jobName: string) {
  if (jobName !== JOB_NAME) return;
  await pruneExpiredVerificationCaptures();
}
