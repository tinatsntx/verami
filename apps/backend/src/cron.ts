import "dotenv/config";

import { assertRuntimeSafety } from "./bootstrap/runtimeSafety";
import { runCronTasks, startCronTaskLoop } from "./runtime/cronTasks";

const truthyValues = new Set(["1", "true", "yes", "on"]);

function envEnabled(name: string): boolean {
  const value = process.env[name];
  if (typeof value !== "string") {
    return false;
  }
  return truthyValues.has(value.trim().toLowerCase());
}

function registerShutdown(stop: () => void) {
  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.info(`[cron] received ${signal}, stopping scheduled tasks`);
    stop();
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

async function main() {
  assertRuntimeSafety();

  const taskName = process.env.CRON_TASK?.trim().toLowerCase() ?? null;
  if (envEnabled("CRON_ONCE")) {
    await runCronTasks(taskName);
    return;
  }

  const handle = startCronTaskLoop(taskName);
  registerShutdown(handle.stop);
}

void main().catch((error) => {
  console.error("[cron] failed to start", error);
  process.exit(1);
});
