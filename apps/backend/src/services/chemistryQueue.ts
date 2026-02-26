import { processChemistryUploads } from "./chemistry";

type ChemistryJob = {
  userId: string;
  enqueuedAt: number;
};

const queue: ChemistryJob[] = [];
let running = 0;
let drainScheduled = false;

function parseConcurrency(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(6, parsed);
}

const CONCURRENCY = parseConcurrency(process.env.CHEMISTRY_PROCESS_CONCURRENCY, 2);

function scheduleDrain() {
  if (drainScheduled) {
    return;
  }
  drainScheduled = true;
  setImmediate(() => {
    drainScheduled = false;
    void drainQueue();
  });
}

async function drainQueue(): Promise<void> {
  while (running < CONCURRENCY && queue.length > 0) {
    const job = queue.shift();
    if (!job) {
      return;
    }
    running += 1;
    void processChemistryUploads(job.userId)
      .then((result) => {
        console.info(
          JSON.stringify({
            level: "info",
            msg: "chemistry_processed",
            userId: job.userId,
            tags: result.tags,
            waitMs: Date.now() - job.enqueuedAt,
          }),
        );
      })
      .catch((error) => {
        console.error(
          JSON.stringify({
            level: "error",
            msg: "chemistry_processing_failed",
            userId: job.userId,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      })
      .finally(() => {
        running -= 1;
        scheduleDrain();
      });
  }
}

export function enqueueChemistryProcessing(userId: string): void {
  queue.push({
    userId,
    enqueuedAt: Date.now(),
  });
  scheduleDrain();
}
