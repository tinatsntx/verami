import { describe, expect, it } from "vitest";

import { listReleaseSignoffBlockers, parseReleaseSignoffRecord } from "./releaseSignoff";

describe("parseReleaseSignoffRecord", () => {
  it("normalizes a phase 2.6 persisted audit payload into a release signoff record", () => {
    const parsed = parseReleaseSignoffRecord({
      schemaVersion: "phase_2_6",
      reviewer: "codex",
      environmentLabel: "staging",
      commitSha: "4191981",
      apiUrl: "https://api.verami.app",
      webUrl: "https://intake.verami.app",
      migrationVersion: "202604151200_phase2",
      attestation: {
        operatorName: "ops-admin",
        approverName: "reviewer",
        startedAt: "2026-04-16T11:00:00.000Z",
        endedAt: "2026-04-16T12:00:00.000Z",
        correctUrlsConfirmed: true,
        correctLaunchModeConfirmed: true,
        expectedLaunchMode: "invite_only_small_cohort",
        observedLaunchMode: "invite_only_small_cohort",
      },
      workerHealth: {
        status: "green",
        notes: null,
        lastHeartbeatAt: "2026-04-16T11:59:00.000Z",
        lastProcessedJobAt: "2026-04-16T11:58:00.000Z",
        backlogCount: 0,
        failedCount: 0,
      },
      cronHealth: { status: "yellow", notes: "purge backlog", staleTaskCount: 1, taskCount: 2 },
      protectedHealth: {
        readinessStatus: "yellow",
        readinessRecommendation: "pilot_go_with_restrictions",
        readinessReasons: ["Purge backlog is still clearing."],
        worker: {
          status: "green",
          notes: null,
          summary: "Worker looks healthy.",
          lastHeartbeatAt: "2026-04-16T11:59:00.000Z",
          lastProcessedJobAt: "2026-04-16T11:58:00.000Z",
          backlogCount: 0,
          failedCount: 0,
          oldestBacklogAgeMinutes: null,
        },
        cron: {
          status: "yellow",
          notes: "purge backlog",
          summary: "Cron needs attention.",
          tasks: [],
        },
      },
      commands: [{ name: "npm run release:smoke:live", status: "passed", output: "pass", required: true }],
      manualChecks: {
        memberLoginLaunchGate: { status: "passed", notes: null, evidenceLinks: [] },
        inviteWaitlistPath: { status: "passed", notes: null, evidenceLinks: [] },
        verificationStatusSurface: { status: "passed", notes: null, evidenceLinks: [] },
        privacyExport: { status: "passed", notes: null, evidenceLinks: [] },
        privacyDeletion: { status: "passed", notes: null, evidenceLinks: [] },
        reportToModerationCase: { status: "passed", notes: null, evidenceLinks: [] },
        adminOpsVisibility: { status: "passed", notes: null, evidenceLinks: [] },
        workerCronHealthVisibility: { status: "passed", notes: null, evidenceLinks: [] },
        launchModeAuditTrail: { status: "passed", notes: null, evidenceLinks: [] },
      },
      requiredDrills: {
        totalRequired: 6,
        completed: 6,
        failed: 0,
        missing: [],
        items: [],
      },
      preflight: {
        executedAt: "2026-04-16T10:55:00.000Z",
        environmentTag: "staging-live",
        expectedLaunchMode: "invite_only_small_cohort",
        safeLiveTestingConfirmed: true,
        safeDatabaseConfirmed: true,
        requiredEnvironment: ["VERAMI_API_URL"],
        warnings: [],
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
      required: true,
    });
    expect(parsed?.attestation.operatorName).toBe("ops-admin");
    expect(parsed?.manualChecks.launchModeAuditTrail.status).toBe("passed");
  });

  it("falls back gracefully when older signoff payloads are missing phase 2.6 fields", () => {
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
      recommendation: "no_go",
      summary: "Legacy no-go.",
      recordedAt: "2026-04-16T12:00:00.000Z",
    });

    expect(parsed?.schemaVersion).toBe("phase_2_6");
    expect(parsed?.attestation.operatorName).toBe("unknown");
    expect(parsed?.manualChecks.memberLoginLaunchGate.status).toBe("not_run");
    expect(parsed?.protectedHealth.worker.status).toBe("green");
  });

  it("flags blocker conditions that should prevent cohort activation", () => {
    const parsed = parseReleaseSignoffRecord({
      schemaVersion: "phase_2_6",
      reviewer: "codex",
      environmentLabel: "staging",
      commitSha: "4191981",
      apiUrl: "https://api.verami.app",
      webUrl: "https://intake.verami.app",
      migrationVersion: "202604151200_phase2",
      attestation: {
        operatorName: "ops-admin",
        approverName: "reviewer",
        startedAt: "2026-04-15T11:00:00.000Z",
        endedAt: "2026-04-15T12:00:00.000Z",
        correctUrlsConfirmed: false,
        correctLaunchModeConfirmed: false,
        expectedLaunchMode: "invite_only_small_cohort",
        observedLaunchMode: "waitlist_only",
      },
      workerHealth: {
        status: "red",
        notes: "worker backlog",
        lastHeartbeatAt: null,
        lastProcessedJobAt: null,
        backlogCount: 12,
        failedCount: 3,
      },
      cronHealth: { status: "red", notes: "stale task", staleTaskCount: 2, taskCount: 2 },
      protectedHealth: {
        readinessStatus: "red",
        readinessRecommendation: "no_go",
        readinessReasons: ["worker backlog"],
        worker: {
          status: "red",
          notes: "worker backlog",
          summary: "Worker health is degraded.",
          lastHeartbeatAt: null,
          lastProcessedJobAt: null,
          backlogCount: 12,
          failedCount: 3,
          oldestBacklogAgeMinutes: 45,
        },
        cron: {
          status: "red",
          notes: "stale task",
          summary: "Cron health is degraded.",
          tasks: [],
        },
      },
      commands: [{ name: "npm run release:live:required", status: "failed", output: "failed", required: true }],
      manualChecks: {
        memberLoginLaunchGate: { status: "failed", notes: null, evidenceLinks: [] },
        inviteWaitlistPath: { status: "passed", notes: null, evidenceLinks: [] },
        verificationStatusSurface: { status: "passed", notes: null, evidenceLinks: [] },
        privacyExport: { status: "passed", notes: null, evidenceLinks: [] },
        privacyDeletion: { status: "passed", notes: null, evidenceLinks: [] },
        reportToModerationCase: { status: "passed", notes: null, evidenceLinks: [] },
        adminOpsVisibility: { status: "passed", notes: null, evidenceLinks: [] },
        workerCronHealthVisibility: { status: "passed", notes: null, evidenceLinks: [] },
        launchModeAuditTrail: { status: "passed", notes: null, evidenceLinks: [] },
      },
      requiredDrills: {
        totalRequired: 6,
        completed: 4,
        failed: 1,
        missing: ["worker_cron_stopped"],
        items: [],
      },
      preflight: {
        executedAt: "2026-04-15T10:55:00.000Z",
        environmentTag: "staging-live",
        expectedLaunchMode: "invite_only_small_cohort",
        safeLiveTestingConfirmed: true,
        safeDatabaseConfirmed: true,
        requiredEnvironment: ["VERAMI_API_URL"],
        warnings: [],
      },
      recommendation: "no_go",
      summary: "Blocked.",
      recordedAt: "2026-04-15T12:00:00.000Z",
    });

    const blockers = listReleaseSignoffBlockers(parsed, "2026-04-17T12:00:00.000Z");

    expect(blockers.join(" ")).toContain("Required command did not pass");
    expect(blockers.join(" ")).toContain("correct URLs");
    expect(blockers.join(" ")).toContain("Protected worker health is red");
    expect(blockers.join(" ")).toContain("Required drills are missing evidence");
    expect(blockers.join(" ")).toContain("stale");
  });
});
