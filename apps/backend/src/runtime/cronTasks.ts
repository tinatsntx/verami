import { getRegionLaunchConfig } from "../services/launchConfig";
import { maybeAutoPromoteRegion, refreshPilotKpis } from "../services/pilotKpi";
import { evaluatePendingReferrals } from "../services/referralProgram";
import { purgeDueSensitiveArtifacts } from "../services/retentionOps";
import { runAccountDeletionProcessingJob } from "../services/accountDeletionService";
import {
  refreshRecentMatchSystemKpis,
  refreshRecentUserMatchMetricProjections,
} from "../services/matchOperatingMetrics";

type CronTaskName =
  | "pilot_kpi_refresh"
  | "referral_evaluation"
  | "match_metrics_refresh"
  | "account_deletion_processing"
  | "sensitive_artifact_purge";

type CronTaskDefinition = {
  name: CronTaskName;
  intervalMs: number;
  disabled: boolean;
  run: () => Promise<void>;
};

type CronRuntimeHandle = {
  stop: () => void;
};

const DEFAULT_INTERVALS: Record<CronTaskName, number> = {
  pilot_kpi_refresh: 6 * 60 * 60 * 1000,
  referral_evaluation: 6 * 60 * 60 * 1000,
  match_metrics_refresh: 60 * 60 * 1000,
  account_deletion_processing: 60 * 60 * 1000,
  sensitive_artifact_purge: 60 * 60 * 1000,
};

function parseInterval(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function buildCronTasks(): CronTaskDefinition[] {
  const userLookbackDays = Number(process.env.MATCH_METRICS_USER_LOOKBACK_DAYS ?? 90);
  const userLimit = Number(process.env.MATCH_METRICS_USER_PROJECTION_LIMIT ?? 500);

  return [
    {
      name: "pilot_kpi_refresh",
      intervalMs: parseInterval("PILOT_KPI_REFRESH_MS", DEFAULT_INTERVALS.pilot_kpi_refresh),
      disabled: process.env.NODE_ENV === "test" || process.env.DISABLE_PILOT_KPI_CRON === "1",
      run: async () => {
        const region = await getRegionLaunchConfig();
        const { records } = await refreshPilotKpis(region, 7);
        await maybeAutoPromoteRegion(region, records);
      },
    },
    {
      name: "referral_evaluation",
      intervalMs: parseInterval("REFERRAL_EVAL_INTERVAL_MS", DEFAULT_INTERVALS.referral_evaluation),
      disabled: process.env.NODE_ENV === "test" || process.env.DISABLE_REFERRAL_CRON === "1",
      run: async () => {
        await evaluatePendingReferrals();
      },
    },
    {
      name: "match_metrics_refresh",
      intervalMs: parseInterval("MATCH_METRICS_REFRESH_MS", DEFAULT_INTERVALS.match_metrics_refresh),
      disabled: process.env.NODE_ENV === "test" || process.env.DISABLE_MATCH_METRICS_CRON === "1",
      run: async () => {
        await Promise.all([
          refreshRecentMatchSystemKpis(7),
          refreshRecentUserMatchMetricProjections({
            lookbackDays: Number.isFinite(userLookbackDays) ? userLookbackDays : 90,
            limit: Number.isFinite(userLimit) ? userLimit : 500,
          }),
        ]);
      },
    },
    {
      name: "account_deletion_processing",
      intervalMs: parseInterval("ACCOUNT_DELETION_CRON_MS", DEFAULT_INTERVALS.account_deletion_processing),
      disabled: process.env.NODE_ENV === "test" || process.env.DISABLE_ACCOUNT_DELETION_CRON === "1",
      run: async () => {
        await runAccountDeletionProcessingJob();
      },
    },
    {
      name: "sensitive_artifact_purge",
      intervalMs: parseInterval("SENSITIVE_ARTIFACT_PURGE_MS", DEFAULT_INTERVALS.sensitive_artifact_purge),
      disabled: process.env.NODE_ENV === "test" || process.env.DISABLE_SENSITIVE_ARTIFACT_PURGE_CRON === "1",
      run: async () => {
        await purgeDueSensitiveArtifacts();
      },
    },
  ];
}

function resolveSelectedTasks(tasks: CronTaskDefinition[], taskName: string | null): CronTaskDefinition[] {
  if (!taskName || taskName === "all") {
    return tasks.filter((task) => !task.disabled);
  }
  return tasks.filter((task) => task.name === taskName && !task.disabled);
}

async function runTask(task: CronTaskDefinition): Promise<void> {
  try {
    await task.run();
    console.info(`[cron] ${task.name} completed`);
  } catch (error) {
    console.error(`[cron] ${task.name} failed`, error);
  }
}

export async function runCronTasks(taskName?: string | null): Promise<void> {
  const tasks = resolveSelectedTasks(buildCronTasks(), taskName ?? null);
  for (const task of tasks) {
    await runTask(task);
  }
}

export function startCronTaskLoop(taskName?: string | null): CronRuntimeHandle {
  const tasks = resolveSelectedTasks(buildCronTasks(), taskName ?? null);
  const timers: NodeJS.Timeout[] = [];

  tasks.forEach((task) => {
    void runTask(task);
    const timer = setInterval(() => {
      void runTask(task);
    }, task.intervalMs);
    timers.push(timer);
  });

  return {
    stop: () => {
      timers.forEach((timer) => clearInterval(timer));
    },
  };
}
