import type { Queue } from "bullmq";
import { createLogger } from "../lib/logger";
import { getDefaultQueue } from "../lib/queues";
import { claimDueDeletionRequests, runAccountDeletionEraser } from "../services/accountDeletionService";

const SCHEDULER_JOB = "accountDeletion:scheduler";
const ERASER_JOB = "accountDeletion:eraser";
const logger = createLogger("account-deletion-job");

export async function enqueueAccountDeletionJob(queue: Queue) {
  await queue.add(
    SCHEDULER_JOB,
    {},
    {
      jobId: SCHEDULER_JOB,
      repeat: { every: 60 * 1000 },
      removeOnComplete: 50,
      removeOnFail: 50
    }
  );
}

export async function processAccountDeletionJob(jobName: string, data?: { requestId?: string }) {
  if (jobName === SCHEDULER_JOB) {
    return runScheduler();
  }
  if (jobName === ERASER_JOB) {
    if (!data?.requestId) {
      logger.warn("Received eraser job without request id");
      return;
    }
    return runEraser(data.requestId);
  }
}

async function runScheduler() {
  try {
    const claimed = await claimDueDeletionRequests();
    const defaultQueue = getDefaultQueue();
    await Promise.all(
      claimed.map((requestId) =>
        defaultQueue.add(
          ERASER_JOB,
          { requestId },
          {
            jobId: `${ERASER_JOB}:${requestId}`,
            attempts: 5,
            backoff: { type: "exponential", delay: 2000 },
            removeOnComplete: 50,
            removeOnFail: 10
          }
        )
      )
    );
  } catch (error) {
    logger.error({ err: error }, "Account deletion scheduler failed");
    throw error;
  }
}

async function runEraser(requestId: string) {
  try {
    await runAccountDeletionEraser(requestId);
  } catch (error) {
    logger.error({ err: error, requestId }, "Account deletion eraser failed");
    throw error;
  }
}
