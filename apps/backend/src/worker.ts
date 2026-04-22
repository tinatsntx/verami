import "dotenv/config";

import { assertRuntimeSafety } from "./bootstrap/runtimeSafety";
import { startDomainEventPublisher } from "./services/domainEventPublisher";

function registerShutdown(stop: () => void) {
  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.info(`[worker] received ${signal}, stopping background publisher`);
    stop();
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

assertRuntimeSafety();

const handle = startDomainEventPublisher();
registerShutdown(handle.stop);
