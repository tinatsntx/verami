import type { Queue } from "bullmq";
import { createLogger } from "../lib/logger";
import { executeDueAccountDeletions } from "../services/accountDeletionService";

const JOB_NAME = "accountDeletionExecutor";
const logger = createLogger("account-deletion-job");

export async function enqueueAccountDeletionJob(queue: Queue) {
  await queue.add(
    JOB_NAME,
    {},
    {
      jobId: JOB_NAME,
      repeat: { every: 60 * 1000 },
      removeOnComplete: 50,
      removeOnFail: 50
    }
  );
}

export async function processAccountDeletionJob(jobName: string) {
  if (jobName !== JOB_NAME) return;
  try {
    await executeDueAccountDeletions();
  } catch (error) {
    logger.error({ err: error }, "Account deletion job run failed");
    throw error;
  }
}
