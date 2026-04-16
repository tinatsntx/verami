import { describe, expect, it } from "vitest";

import { parseReleaseSignoffRecord } from "./releaseSignoff";

describe("parseReleaseSignoffRecord", () => {
  it("normalizes a persisted audit payload into a release signoff record", () => {
    const parsed = parseReleaseSignoffRecord({
      reviewer: "codex",
      environmentLabel: "staging",
      commitSha: "4191981",
      apiUrl: "https://api.verami.app",
      webUrl: "https://intake.verami.app",
      migrationVersion: "202604151200_phase2",
      workerHealth: { status: "green", notes: null },
      cronHealth: { status: "yellow", notes: "purge backlog" },
      commands: [{ name: "npm run release:smoke:live", status: "passed", output: "pass" }],
      manualChecks: {
        reportToModeration: "passed",
        moderationVisible: "passed",
        privacyExport: "passed",
        deletionPath: "pending",
        launchModeChange: "passed",
        trustModeTruthfulness: "passed",
      },
      recommendation: "pilot_go_with_restrictions",
      summary: "Keep the cohort capped while backlog clears.",
      recordedAt: "2026-04-16T12:00:00.000Z",
    });

    expect(parsed).toMatchObject({
      reviewer: "codex",
      environmentLabel: "staging",
      recommendation: "pilot_go_with_restrictions",
      workerHealth: { status: "green" },
      cronHealth: { status: "yellow" },
    });
    expect(parsed?.commands[0]).toMatchObject({
      name: "npm run release:smoke:live",
      status: "passed",
    });
  });
});
