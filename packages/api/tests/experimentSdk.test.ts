import { beforeEach, describe, expect, test, vi } from "vitest";
import { ExperimentSDK } from "../src/experiments/sdk";
import { prisma } from "../src/lib/prisma";
import * as eventBus from "../src/events/eventBus";
import * as dashboards from "../src/analytics/dashboards";
import { ExperimentStatus } from "@prisma/client";

describe("ExperimentSDK", () => {
  const sdk = new ExperimentSDK(0);

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(eventBus, "publishEvent").mockImplementation(() => undefined);
    vi.spyOn(dashboards, "recordExperimentExposure").mockImplementation(() => undefined);
  });

  test("returns control when experiment missing or paused", async () => {
    vi.spyOn(prisma.experiment, "findUnique").mockResolvedValueOnce(null as any);
    const variation = await sdk.assign("user_a", "missing");
    expect(variation).toBe("control");
  });

  test("is sticky per user and logs exposure", async () => {
    const experimentRecord = {
      id: "exp_1",
      key: "opening_moves_copy",
      status: ExperimentStatus.running,
      variations: [
        { name: "control", weight: 0.5 },
        { name: "variant", weight: 0.5 }
      ]
    };
    vi.spyOn(prisma.experiment, "findUnique").mockResolvedValue(experimentRecord as any);
    const assignments: Array<{ variation: string }> = [];
    vi.spyOn(prisma.experimentAssignment, "findFirst")
      .mockResolvedValueOnce(null as any)
      .mockImplementation(async () => assignments[0] as any);
    const createSpy = vi
      .spyOn(prisma.experimentAssignment, "create")
      .mockImplementation(async ({ data }) => {
        assignments[0] = { variation: data.variation };
        return assignments[0] as any;
      });

    const first = await sdk.assign("user_a", "opening_moves_copy");
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(assignments[0]?.variation).toBe(first);
    const second = await sdk.assign("user_a", "opening_moves_copy");
    expect(second).toBe(first);
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(eventBus.publishEvent).toHaveBeenCalledWith(
      "experiment.exposure",
      expect.objectContaining({ experimentKey: "opening_moves_copy", variation: first })
    );
    expect(dashboards.recordExperimentExposure).toHaveBeenCalledWith("opening_moves_copy", first);
  });
});
