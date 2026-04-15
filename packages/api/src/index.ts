import { env } from "./config/env";
import { createApp } from "./app";
import { startTelemetry } from "./telemetry/otel";
import { prisma } from "./lib/prisma";
import { getRedis } from "./lib/redis";
import { getDefaultQueue } from "./lib/queues";
import { enqueueExpiryJob, processExpiryJob } from "./services/matchService";
import { enqueueVerificationTtlJob, processVerificationTtlJob } from "./jobs/verificationTtlJob";
import { enqueueProxySessionJob, processProxySessionJob } from "./jobs/proxySessionJob";
import { enqueueSmsQuotaResetJob, processSmsQuotaResetJob } from "./jobs/smsQuotaResetJob";
import { processSmsSendJob } from "./jobs/smsSendJob";
import { enqueueAccountDeletionJob, processAccountDeletionJob } from "./jobs/accountDeletionJob";
import { Worker } from "bullmq";
import Redis from "ioredis";
import { createLogger } from "./lib/logger";
import { LEGACY_BACKEND_GUARDRAIL_MESSAGE } from "./routes/legacyRouteInventory";

const logger = createLogger("verami-api");

async function bootstrap() {
  await startTelemetry();
  await prisma.$connect();
  const redisClient = getRedis();
  const defaultQueue = getDefaultQueue();
  await redisClient.connect();
  await defaultQueue.waitUntilReady();
  await enqueueExpiryJob(defaultQueue);
  await enqueueVerificationTtlJob(defaultQueue);
  await enqueueProxySessionJob(defaultQueue);
  await enqueueSmsQuotaResetJob(defaultQueue);
  await enqueueAccountDeletionJob(defaultQueue);

  const worker = new Worker(
    defaultQueue.name,
    async (job) => {
      await processExpiryJob(job.name);
      await processVerificationTtlJob(job.name);
      await processProxySessionJob(job.name);
      await processSmsQuotaResetJob(job.name);
      await processAccountDeletionJob(job.name, job.data as any);
      return processSmsSendJob(job.name, job.data as any);
    },
    {
      connection: new Redis(env.REDIS_URL)
    }
  );
  worker.on("failed", (job, err) => {
    logger.error({ jobId: job?.id, err }, "Queue job failed");
  });

  const app = createApp();
  app.listen(env.PORT, () => {
    logger.warn({ canonicalBackend: "apps/backend" }, LEGACY_BACKEND_GUARDRAIL_MESSAGE);
    logger.info({ port: env.PORT }, "API listening");
  });
}

bootstrap().catch((error) => {
  logger.error(error, "API failed to start");
  process.exit(1);
});
