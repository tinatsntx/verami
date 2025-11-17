import type { Queue } from "bullmq";
import { clearExpiredQuota } from "../services/smsPolicy";

const JOB_NAME = "sms:quota:reset";

export async function enqueueSmsQuotaResetJob(queue: Queue) {
  await queue.add(
    JOB_NAME,
    {},
    {
      jobId: JOB_NAME,
      repeat: {
        pattern: "0 5 * * *",
        tz: "UTC"
      },
      removeOnComplete: 10,
      removeOnFail: 10
    }
  );
}

export async function processSmsQuotaResetJob(name: string) {
  if (name !== JOB_NAME) return;
  await clearExpiredQuota();
}
