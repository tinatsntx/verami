type MatchActivationSnapshot = {
  created: number;
  extended: number;
  started: number;
  expired: number;
};

type IdvFunnelSnapshot = {
  attempted: number;
  approved: number;
  declined: number;
};

type CallMetricsSnapshot = {
  started: number;
  ended: number;
  feedback: number;
};

type SafetySnapshot = {
  moderationActions: number;
  blocks: number;
  reports: number;
};

type ExperimentSnapshot = Record<string, Record<string, number>>;

export type DashboardSnapshot = {
  matchActivation: MatchActivationSnapshot;
  idvFunnel: IdvFunnelSnapshot;
  callMetrics: CallMetricsSnapshot;
  safety: SafetySnapshot;
  experiments: ExperimentSnapshot;
};

const snapshot: DashboardSnapshot = {
  matchActivation: { created: 0, extended: 0, started: 0, expired: 0 },
  idvFunnel: { attempted: 0, approved: 0, declined: 0 },
  callMetrics: { started: 0, ended: 0, feedback: 0 },
  safety: { moderationActions: 0, blocks: 0, reports: 0 },
  experiments: {}
};

type Exporter = (snapshot: DashboardSnapshot) => void;
const exporters: Set<Exporter> = new Set();

function emit() {
  const clone = getDashboardSnapshot();
  exporters.forEach((cb) => {
    try {
      cb(clone);
    } catch (error) {
      // dashboard exporters are best-effort; swallow to avoid cascading failures
      // eslint-disable-next-line no-console
      console.warn("dashboard exporter failed", error);
    }
  });
}

export function registerDashboardExporter(exporter: Exporter) {
  exporters.add(exporter);
  return () => exporters.delete(exporter);
}

export function resetDashboards() {
  snapshot.matchActivation = { created: 0, extended: 0, started: 0, expired: 0 };
  snapshot.idvFunnel = { attempted: 0, approved: 0, declined: 0 };
  snapshot.callMetrics = { started: 0, ended: 0, feedback: 0 };
  snapshot.safety = { moderationActions: 0, blocks: 0, reports: 0 };
  snapshot.experiments = {};
}

export function getDashboardSnapshot(): DashboardSnapshot {
  return {
    matchActivation: { ...snapshot.matchActivation },
    idvFunnel: { ...snapshot.idvFunnel },
    callMetrics: { ...snapshot.callMetrics },
    safety: { ...snapshot.safety },
    experiments: JSON.parse(JSON.stringify(snapshot.experiments))
  };
}

export function recordMatchActivation(stage: keyof MatchActivationSnapshot) {
  snapshot.matchActivation[stage] += 1;
  emit();
}

export function recordIdvFunnel(stage: keyof IdvFunnelSnapshot) {
  snapshot.idvFunnel[stage] += 1;
  emit();
}

export function recordCallMetric(stage: keyof CallMetricsSnapshot) {
  snapshot.callMetrics[stage] += 1;
  emit();
}

export function recordSafetyKpi(metric: keyof SafetySnapshot) {
  snapshot.safety[metric] += 1;
  emit();
}

export function recordExperimentExposure(experimentKey: string, variation: string) {
  if (!snapshot.experiments[experimentKey]) {
    snapshot.experiments[experimentKey] = {};
  }
  const bucket = snapshot.experiments[experimentKey];
  bucket[variation] = (bucket[variation] ?? 0) + 1;
  emit();
}
