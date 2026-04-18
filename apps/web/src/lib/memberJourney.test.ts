import { describe, expect, it } from "vitest";

import { buildIntakeProgressModel, resolveMemberJourneyStepFromPath } from "./memberJourney";

describe("buildIntakeProgressModel", () => {
  it("marks the current step, required progress, and optional chemistry correctly", () => {
    const model = buildIntakeProgressModel("preferences");

    expect(model.progressLabel).toBe("3/8 required steps completed");
    expect(model.completionLabel).toBe("5 required steps remain");
    expect(model.resumeLabel).toContain("1 optional polish step remains");

    const preferences = model.steps.find((step) => step.id === "preferences");
    const chemistry = model.steps.find((step) => step.id === "chemistry");

    expect(preferences?.status).toBe("current");
    expect(preferences?.required).toBe(true);
    expect(chemistry?.required).toBe(false);
    expect(chemistry?.status).toBe("upcoming");
  });

  it("treats chemistry as optional after RCFA is complete", () => {
    const model = buildIntakeProgressModel("chemistry");

    expect(model.progressLabel).toBe("8/8 required steps completed");
    expect(model.completionLabel).toBe("Required profile setup is complete");
    expect(model.afterCompletion).toContain("Chemistry stays additive");
  });
});

describe("resolveMemberJourneyStepFromPath", () => {
  it("keeps intake in the profile step and media in verification", () => {
    expect(resolveMemberJourneyStepFromPath("/intake/preferences")).toBe("profile");
    expect(resolveMemberJourneyStepFromPath("/intake/media")).toBe("verify");
    expect(resolveMemberJourneyStepFromPath("/dashboard/payments")).toBe("plans");
  });
});
