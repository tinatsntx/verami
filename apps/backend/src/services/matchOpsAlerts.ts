import type { MatchOperatingMetrics } from "./matchOperatingMetrics";

type ThresholdDirection = "below" | "above";

export type MatchOpsAlertStatus = "healthy" | "watch" | "alert" | "insufficient_data";

export type MatchOpsAlert = {
  key: "chat_open_rate" | "first_message_rate" | "successful_date_rate" | "no_show_rate";
  title: string;
  status: MatchOpsAlertStatus;
  value: number | null;
  unit: "percent";
  direction: ThresholdDirection;
  watchThreshold: number;
  alertThreshold: number;
  summary: string;
};

export type MatchOpsDerivedRates = {
  chatOpenRatePer100VerifiedActiveUsers: number | null;
  firstMessageRate: number | null;
  successfulDateRate: number | null;
  noShowRate: number | null;
};

type ThresholdConfig = {
  chatOpenRateWatch: number;
  chatOpenRateAlert: number;
  firstMessageRateWatch: number;
  firstMessageRateAlert: number;
  successfulDateRateWatch: number;
  successfulDateRateAlert: number;
  noShowRateWatch: number;
  noShowRateAlert: number;
};

function parseNumberEnv(name: string, fallback: number): number {
  const parsed = Number(process.env[name]);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return parsed;
}

function roundRate(value: number | null): number | null {
  if (value == null || !Number.isFinite(value)) {
    return null;
  }
  return Number(value.toFixed(2));
}

function rate(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  return roundRate((numerator / denominator) * 100);
}

function readThresholds(): ThresholdConfig {
  return {
    chatOpenRateWatch: parseNumberEnv("MATCH_OPS_CHAT_OPEN_RATE_WATCH", 25),
    chatOpenRateAlert: parseNumberEnv("MATCH_OPS_CHAT_OPEN_RATE_ALERT", 10),
    firstMessageRateWatch: parseNumberEnv("MATCH_OPS_FIRST_MESSAGE_RATE_WATCH", 60),
    firstMessageRateAlert: parseNumberEnv("MATCH_OPS_FIRST_MESSAGE_RATE_ALERT", 40),
    successfulDateRateWatch: parseNumberEnv("MATCH_OPS_SUCCESSFUL_DATE_RATE_WATCH", 45),
    successfulDateRateAlert: parseNumberEnv("MATCH_OPS_SUCCESSFUL_DATE_RATE_ALERT", 25),
    noShowRateWatch: parseNumberEnv("MATCH_OPS_NO_SHOW_RATE_WATCH", 20),
    noShowRateAlert: parseNumberEnv("MATCH_OPS_NO_SHOW_RATE_ALERT", 35),
  };
}

export function computeMatchOpsDerivedRates(
  snapshot: MatchOperatingMetrics["system"] | null | undefined,
): MatchOpsDerivedRates {
  if (!snapshot) {
    return {
      chatOpenRatePer100VerifiedActiveUsers: null,
      firstMessageRate: null,
      successfulDateRate: null,
      noShowRate: null,
    };
  }

  return {
    chatOpenRatePer100VerifiedActiveUsers: rate(snapshot.chatsOpened, snapshot.verifiedActiveUsers),
    firstMessageRate: rate(snapshot.matchesWithFirstMessage, snapshot.chatsOpened),
    successfulDateRate: rate(snapshot.successfulDates, snapshot.dateStakeAuthorizations),
    noShowRate: rate(snapshot.noShowOrFailedDates, snapshot.successfulDates + snapshot.noShowOrFailedDates),
  };
}

function summarizeAlert(params: {
  title: string;
  value: number | null;
  status: MatchOpsAlertStatus;
  direction: ThresholdDirection;
  watchThreshold: number;
  alertThreshold: number;
}): string {
  if (params.value == null) {
    return `${params.title} does not have enough data yet.`;
  }
  if (params.status === "alert") {
    return params.direction === "below"
      ? `${params.title} is below the alert threshold.`
      : `${params.title} is above the alert threshold.`;
  }
  if (params.status === "watch") {
    return params.direction === "below"
      ? `${params.title} is below the watch threshold and needs attention.`
      : `${params.title} is above the watch threshold and needs attention.`;
  }
  return `${params.title} is inside the healthy band.`;
}

function classifyThreshold(params: {
  value: number | null;
  direction: ThresholdDirection;
  watchThreshold: number;
  alertThreshold: number;
}): MatchOpsAlertStatus {
  const { value, direction, watchThreshold, alertThreshold } = params;
  if (value == null) {
    return "insufficient_data";
  }

  if (direction === "below") {
    if (value <= alertThreshold) return "alert";
    if (value <= watchThreshold) return "watch";
    return "healthy";
  }

  if (value >= alertThreshold) return "alert";
  if (value >= watchThreshold) return "watch";
  return "healthy";
}

export function buildMatchOpsAlerts(
  snapshot: MatchOperatingMetrics["system"] | null | undefined,
): {
  derivedRates: MatchOpsDerivedRates;
  alerts: MatchOpsAlert[];
} {
  const thresholds = readThresholds();
  const derivedRates = computeMatchOpsDerivedRates(snapshot);

  const alerts: MatchOpsAlert[] = [
    {
      key: "chat_open_rate",
      title: "Chat open rate / 100 verified actives",
      value: derivedRates.chatOpenRatePer100VerifiedActiveUsers,
      unit: "percent",
      direction: "below",
      watchThreshold: thresholds.chatOpenRateWatch,
      alertThreshold: thresholds.chatOpenRateAlert,
      status: classifyThreshold({
        value: derivedRates.chatOpenRatePer100VerifiedActiveUsers,
        direction: "below",
        watchThreshold: thresholds.chatOpenRateWatch,
        alertThreshold: thresholds.chatOpenRateAlert,
      }),
      summary: "",
    },
    {
      key: "first_message_rate",
      title: "First-message rate",
      value: derivedRates.firstMessageRate,
      unit: "percent",
      direction: "below",
      watchThreshold: thresholds.firstMessageRateWatch,
      alertThreshold: thresholds.firstMessageRateAlert,
      status: classifyThreshold({
        value: derivedRates.firstMessageRate,
        direction: "below",
        watchThreshold: thresholds.firstMessageRateWatch,
        alertThreshold: thresholds.firstMessageRateAlert,
      }),
      summary: "",
    },
    {
      key: "successful_date_rate",
      title: "Successful-date rate",
      value: derivedRates.successfulDateRate,
      unit: "percent",
      direction: "below",
      watchThreshold: thresholds.successfulDateRateWatch,
      alertThreshold: thresholds.successfulDateRateAlert,
      status: classifyThreshold({
        value: derivedRates.successfulDateRate,
        direction: "below",
        watchThreshold: thresholds.successfulDateRateWatch,
        alertThreshold: thresholds.successfulDateRateAlert,
      }),
      summary: "",
    },
    {
      key: "no_show_rate",
      title: "No-show rate",
      value: derivedRates.noShowRate,
      unit: "percent",
      direction: "above",
      watchThreshold: thresholds.noShowRateWatch,
      alertThreshold: thresholds.noShowRateAlert,
      status: classifyThreshold({
        value: derivedRates.noShowRate,
        direction: "above",
        watchThreshold: thresholds.noShowRateWatch,
        alertThreshold: thresholds.noShowRateAlert,
      }),
      summary: "",
    },
  ];

  alerts.forEach((alert) => {
    alert.summary = summarizeAlert({
      title: alert.title,
      value: alert.value,
      status: alert.status,
      direction: alert.direction,
      watchThreshold: alert.watchThreshold,
      alertThreshold: alert.alertThreshold,
    });
  });

  return {
    derivedRates,
    alerts,
  };
}
