import type { Queue } from "bullmq";
import { getDefaultQueue } from "../lib/queues";
import { sendConciergeMessage, type ConciergeSmsPayload } from "../services/conciergeSmsService";
import { createLogger } from "../lib/logger";

const JOB_NAME = "sms:send";
const logger = createLogger("sms-send-job");

export async function enqueueSmsSendJob(queue: Queue, payload: ConciergeSmsPayload, delayMs = 0) {
  await queue.add(JOB_NAME, payload, {
    delay: Math.max(0, delayMs),
    removeOnComplete: 200,
    removeOnFail: 100
  });
}

export async function processSmsSendJob(name: string, data: ConciergeSmsPayload) {
  if (name !== JOB_NAME) return;
  try {
    const result = await sendConciergeMessage(data);
    if (result.kind === "sent") {
      return { id: result.sid, channel: "sms" };
    }
    await enqueueSmsSendJob(getDefaultQueue(), data, result.delayMs);
    return { queued: true, reason: result.reason };
  } catch (error) {
    logger.error({ err: error, userId: data.userId, templateKey: data.templateKey }, "SMS job failed");
    throw error;
  }
}
