import "dotenv/config";

import { createApp } from "./app";
import { assertRuntimeSafety } from "./bootstrap/runtimeSafety";
import { logUnhandledRejection } from "./bootstrap/unhandledRejection";
import { mountEmailRoutes } from "./server/authEmail";
import { getRegionLaunchConfig } from "./services/launchConfig";
import { startDomainEventPublisher } from "./services/domainEventPublisher";
import { maybeAutoPromoteRegion, refreshPilotKpis } from "./services/pilotKpi";
import { evaluatePendingReferrals } from "./services/referralProgram";
import { seedGodModeUsers } from "./services/godMode";
import { processDueAccountDeletionRequests } from "./services/accountDeletionService";
import {
  refreshRecentMatchSystemKpis,
  refreshRecentUserMatchMetricProjections,
} from "./services/matchOperatingMetrics";
import { createServer } from "http";
import { reportOpenAIStartup } from './ai/startupProbe';

process.on("unhandledRejection", logUnhandledRejection);

assertRuntimeSafety();
const app = createApp();

void seedGodModeUsers().catch((error) => {
  console.error("[god-mode] failed to seed test accounts", error);
});

mountEmailRoutes(app);

app.get("/", (_req, res) => {
  res
    .type("text/plain")
    .send("Duet Concierge backend is running. See /health for status.");
});

const port = Number(process.env.PORT) || 4000;
const host = process.env.HOST ?? "0.0.0.0";
const server = createServer(app);

server.listen(port, host, () => {
  const displayHost = host === "0.0.0.0" ? "localhost" : host;
  console.log("[duet] API listening on http://" + displayHost + ":" + port + " (bound to " + host + ")");
  void reportOpenAIStartup();
});

let shuttingDown = false;
const shutdown = (signal: NodeJS.Signals) => {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.info(`[duet] received ${signal}, shutting down HTTP server`);
  server.close((error) => {
    if (error) {
      console.error("[duet] HTTP shutdown failed", error);
      process.exit(1);
      return;
    }
    process.exit(0);
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

const schedulePilotKpiRefresh = () => {
  if (process.env.NODE_ENV === "test" || process.env.DISABLE_PILOT_KPI_CRON === "1") {
    return;
  }

  const intervalMs = Number(process.env.PILOT_KPI_REFRESH_MS ?? 6 * 60 * 60 * 1000);

  const refresh = async () => {
    try {
      const region = await getRegionLaunchConfig();
      const { records } = await refreshPilotKpis(region, 7);
      await maybeAutoPromoteRegion(region, records);
    } catch (error) {
      console.error("[pilot-kpi] refresh failed", error);
    }
  };

  void refresh();
  setInterval(refresh, Number.isFinite(intervalMs) ? intervalMs : 6 * 60 * 60 * 1000);
};

schedulePilotKpiRefresh();

const scheduleReferralEvaluation = () => {
  if (process.env.NODE_ENV === "test" || process.env.DISABLE_REFERRAL_CRON === "1") {
    return;
  }

  const intervalMs = Number(process.env.REFERRAL_EVAL_INTERVAL_MS ?? 6 * 60 * 60 * 1000);

  const refresh = async () => {
    try {
      await evaluatePendingReferrals();
    } catch (error) {
      console.error("[referrals] evaluation failed", error);
    }
  };

  void refresh();
  setInterval(refresh, Number.isFinite(intervalMs) ? intervalMs : 6 * 60 * 60 * 1000);
};

scheduleReferralEvaluation();

const scheduleMatchMetricsRefresh = () => {
  if (process.env.NODE_ENV === "test" || process.env.DISABLE_MATCH_METRICS_CRON === "1") {
    return;
  }

  const intervalMs = Number(process.env.MATCH_METRICS_REFRESH_MS ?? 60 * 60 * 1000);
  const userLookbackDays = Number(process.env.MATCH_METRICS_USER_LOOKBACK_DAYS ?? 90);
  const userLimit = Number(process.env.MATCH_METRICS_USER_PROJECTION_LIMIT ?? 500);

  const run = async () => {
    try {
      await Promise.all([
        refreshRecentMatchSystemKpis(7),
        refreshRecentUserMatchMetricProjections({
          lookbackDays: Number.isFinite(userLookbackDays) ? userLookbackDays : 90,
          limit: Number.isFinite(userLimit) ? userLimit : 500,
        }),
      ]);
    } catch (error) {
      console.error("[match-metrics] refresh failed", error);
    }
  };

  void run();
  setInterval(run, Number.isFinite(intervalMs) ? intervalMs : 60 * 60 * 1000);
};

scheduleMatchMetricsRefresh();

const scheduleAccountDeletionProcessing = () => {
  if (process.env.NODE_ENV === "test" || process.env.DISABLE_ACCOUNT_DELETION_CRON === "1") {
    return;
  }

  const intervalMs = Number(process.env.ACCOUNT_DELETION_CRON_MS ?? 60 * 60 * 1000);

  const run = async () => {
    try {
      await processDueAccountDeletionRequests();
    } catch (error) {
      console.error("[account-deletion] processing failed", error);
    }
  };

  void run();
  setInterval(run, Number.isFinite(intervalMs) ? intervalMs : 60 * 60 * 1000);
};

scheduleAccountDeletionProcessing();

if (process.env.NODE_ENV !== "test") {
  startDomainEventPublisher();
}

