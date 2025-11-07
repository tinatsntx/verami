import { describe, expect, test } from "vitest";
import {
  getDashboardSnapshot,
  recordCallMetric,
  recordExperimentExposure,
  recordIdvFunnel,
  recordMatchActivation,
  recordSafetyKpi,
  registerDashboardExporter,
  resetDashboards
} from "../src/analytics/dashboards";

describe("dashboard registry", () => {
  test("records metrics and notifies exporters", () => {
    resetDashboards();
    const received: any[] = [];
    const unregister = registerDashboardExporter((payload) => received.push(payload));

    recordMatchActivation("created");
    recordMatchActivation("extended");
    recordIdvFunnel("attempted");
    recordCallMetric("feedback");
    recordSafetyKpi("moderationActions");
    recordExperimentExposure("opening_moves_copy", "variant");

    const snapshot = getDashboardSnapshot();
    expect(snapshot.matchActivation.created).toBe(1);
    expect(snapshot.matchActivation.extended).toBe(1);
    expect(snapshot.idvFunnel.attempted).toBe(1);
    expect(snapshot.callMetrics.feedback).toBe(1);
    expect(snapshot.safety.moderationActions).toBe(1);
    expect(snapshot.experiments.opening_moves_copy.variant).toBe(1);
    expect(received.length).toBeGreaterThan(0);
    unregister();
  });
});
