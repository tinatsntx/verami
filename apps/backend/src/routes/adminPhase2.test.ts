import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  moderationCasesMock,
  buildLaunchControlPresetMock,
  summarizePilotLaunchStateMock,
  getPilotActiveMemberCountMock,
  getPilotHealthSnapshotMock,
  getPilotNewMemberCountTodayMock,
  getFirstCohortActivationGateMock,
  getLatestPilotDrillSummaryMock,
  getLatestReleaseAttestationCaptureRecordMock,
  getLatestReleaseEvidenceBundleMock,
  getLatestReleaseHealthCaptureRecordMock,
  getLatestReleaseSignoffRecordMock,
  getReleaseHealthFreshnessMinutesMock,
  recordPilotDrillEvidenceMock,
  recordReleaseAttestationCaptureMock,
  recordReleaseCohortEventMock,
  recordReleaseHealthCaptureMock,
  recordReleaseSignoffMock,
  getRetentionHealthSnapshotMock,
  getRegionLaunchConfigMock,
  collectTrustRegistryIssuesMock,
  getTrustFeatureStatusesMock,
  adminAuditCreateMock,
  regionLaunchConfigUpdateMock,
} = vi.hoisted(() => ({
  moderationCasesMock: {
    addModerationCaseNote: vi.fn(),
    applyModerationCaseAction: vi.fn(),
    assignModerationCase: vi.fn(),
    getModerationCaseDetail: vi.fn(),
    listModerationCases: vi.fn(),
    reopenModerationCase: vi.fn(),
    resolveModerationCase: vi.fn(),
    updateModerationCaseSeverity: vi.fn(),
  },
  buildLaunchControlPresetMock: vi.fn(),
  summarizePilotLaunchStateMock: vi.fn(),
  getPilotActiveMemberCountMock: vi.fn(),
  getPilotHealthSnapshotMock: vi.fn(),
  getPilotNewMemberCountTodayMock: vi.fn(),
  getFirstCohortActivationGateMock: vi.fn(),
  getLatestPilotDrillSummaryMock: vi.fn(),
  getLatestReleaseAttestationCaptureRecordMock: vi.fn(),
  getLatestReleaseEvidenceBundleMock: vi.fn(),
  getLatestReleaseHealthCaptureRecordMock: vi.fn(),
  getLatestReleaseSignoffRecordMock: vi.fn(),
  getReleaseHealthFreshnessMinutesMock: vi.fn(),
  recordPilotDrillEvidenceMock: vi.fn(),
  recordReleaseAttestationCaptureMock: vi.fn(),
  recordReleaseCohortEventMock: vi.fn(),
  recordReleaseHealthCaptureMock: vi.fn(),
  recordReleaseSignoffMock: vi.fn(),
  getRetentionHealthSnapshotMock: vi.fn(),
  getRegionLaunchConfigMock: vi.fn(),
  collectTrustRegistryIssuesMock: vi.fn(),
  getTrustFeatureStatusesMock: vi.fn(),
  adminAuditCreateMock: vi.fn(),
  regionLaunchConfigUpdateMock: vi.fn(),
}));

vi.mock("../services/moderationCases", () => moderationCasesMock);
vi.mock("../services/launchControls", () => ({
  buildLaunchControlPreset: buildLaunchControlPresetMock,
  summarizePilotLaunchState: summarizePilotLaunchStateMock,
}));
vi.mock("../services/pilotHealth", () => ({
  getPilotActiveMemberCount: getPilotActiveMemberCountMock,
  getPilotHealthSnapshot: getPilotHealthSnapshotMock,
  getPilotNewMemberCountToday: getPilotNewMemberCountTodayMock,
}));
vi.mock("../services/releaseSignoff", () => ({
  getFirstCohortActivationGate: getFirstCohortActivationGateMock,
  getLatestPilotDrillSummary: getLatestPilotDrillSummaryMock,
  getLatestReleaseAttestationCaptureRecord: getLatestReleaseAttestationCaptureRecordMock,
  getLatestReleaseEvidenceBundle: getLatestReleaseEvidenceBundleMock,
  getLatestReleaseHealthCaptureRecord: getLatestReleaseHealthCaptureRecordMock,
  getLatestReleaseSignoffRecord: getLatestReleaseSignoffRecordMock,
  getReleaseHealthFreshnessMinutes: getReleaseHealthFreshnessMinutesMock,
  recordPilotDrillEvidence: recordPilotDrillEvidenceMock,
  recordReleaseAttestationCapture: recordReleaseAttestationCaptureMock,
  recordReleaseCohortEvent: recordReleaseCohortEventMock,
  recordReleaseHealthCapture: recordReleaseHealthCaptureMock,
  recordReleaseSignoff: recordReleaseSignoffMock,
}));
vi.mock("../services/retentionOps", () => ({
  getRetentionHealthSnapshot: getRetentionHealthSnapshotMock,
}));
vi.mock("../services/launchConfig", () => ({
  getRegionLaunchConfig: getRegionLaunchConfigMock,
}));
vi.mock("../services/trustRegistry", () => ({
  collectTrustRegistryIssues: collectTrustRegistryIssuesMock,
  getTrustFeatureStatuses: getTrustFeatureStatusesMock,
}));
vi.mock("../db/prisma", () => ({
  prisma: {
    adminAudit: {
      create: adminAuditCreateMock,
    },
    regionLaunchConfig: {
      update: regionLaunchConfigUpdateMock,
    },
  },
}));

import { adminPhase2Router } from "./adminPhase2";

describe("admin phase 2 routes", () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).adminUser = "admin-test";
    (req as any).requestId = "req-test";
    next();
  });
  app.use("/api/admin", adminPhase2Router);

  beforeEach(() => {
    vi.clearAllMocks();

    const region = {
      regionKey: "test-region",
      name: "Test Region",
      centerLat: 30,
      centerLng: -97,
      radiusMiles: 25,
      mode: "WAITLIST_ONLY",
      regionEnabled: true,
      admitsPaused: false,
      invitesPaused: false,
      newMemberDailyCap: null,
      activeMemberCap: 10,
      fallbackMessage: null,
      autoPromoteEnabled: false,
      promoteCriteriaJson: null,
      zipPrefixesJson: [],
      pilotCitiesJson: [],
      updatedAt: new Date("2026-04-16T00:00:00.000Z"),
      updatedByAdminId: null,
    };
    const updatedRegion = {
      ...region,
      mode: "INVITE_ONLY",
      newMemberDailyCap: 25,
      activeMemberCap: 25,
      fallbackMessage: null,
      updatedByAdminId: "admin-test",
    };
    const signoff = {
      schemaVersion: "phase_2_10",
      reviewer: "codex",
      environmentLabel: "staging",
      environmentTag: "staging-live",
      commitSha: "4191981",
      apiUrl: "https://api.verami.app",
      webUrl: "https://intake.verami.app",
      migrationVersion: "202604161200_phase2_7",
      attestation: {
        operatorName: "ops-admin",
        operatorRole: "Launch operator",
        approverName: "launch-reviewer",
        approverRole: "Approver",
        commitSha: "4191981",
        apiUrlUsed: "https://api.verami.app",
        webUrlUsed: "https://intake.verami.app",
        startedAt: "2026-04-16T11:00:00.000Z",
        endedAt: "2026-04-16T11:30:00.000Z",
        correctUrlsConfirmed: true,
        correctLaunchModeConfirmed: true,
        goNoGoCriteriaAcknowledged: true,
        expectedLaunchMode: "invite_only_small_cohort",
        observedLaunchMode: "invite_only_small_cohort",
        notes: null,
        evidenceLinks: [],
      },
      workerHealth: {
        status: "green",
        notes: null,
        lastHeartbeatAt: "2026-04-16T11:59:00.000Z",
        lastProcessedJobAt: "2026-04-16T11:58:00.000Z",
        backlogCount: 0,
        failedCount: 0,
      },
      cronHealth: {
        status: "green",
        notes: null,
        staleTaskCount: 0,
        taskCount: 2,
      },
      protectedHealth: {
        readinessStatus: "green",
        readinessRecommendation: "pilot_go",
        readinessReasons: [],
        worker: {
          status: "green",
          notes: null,
          summary: "Worker healthy.",
          lastHeartbeatAt: "2026-04-16T11:59:00.000Z",
          lastProcessedJobAt: "2026-04-16T11:58:00.000Z",
          backlogCount: 0,
          failedCount: 0,
          oldestBacklogAgeMinutes: null,
        },
        cron: {
          status: "green",
          notes: null,
          summary: "Cron healthy.",
          tasks: [],
        },
      },
      commands: [{ name: "npm run release:live:required", status: "passed", output: "pass", required: true }],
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
        stale: [],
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
        toolchain: {
          requiredNode: "20.19.0",
          requiredNpm: "10.x",
          actualNode: "20.19.0",
          actualNpm: "10.8.0",
        },
      },
      recommendation: "pilot_go",
      summary: "Ready for first cohort activation.",
      liveEvidence: {
        attestationSource: "backend_capture",
        attestationRecordedAt: "2026-04-16T11:31:00.000Z",
        healthCaptureRecordedAt: "2026-04-16T11:32:00.000Z",
        healthCaptureFreshUntil: "2026-04-16T11:52:00.000Z",
        healthCaptureActor: "admin-test",
        healthCaptureEnvironmentTag: "staging-live",
        drillSource: "backend_capture",
        requiredDrillMaxAgeHours: 168,
        bundleJsonPath: "docs/release-signoff/2026-04-16-phase-2-7.json",
      },
      managedRunner: {
        runnerType: "managed",
        environmentName: "pilot-live-signoff",
        workflowName: "Release Go/No-Go",
        workflowRunId: "42",
        workflowRunAttempt: "1",
        workflowRunUrl: "https://github.com/example/repo/actions/runs/42",
      },
      releaseMetadata: {
        releaseSha: "4191981",
        environmentLabel: "staging",
        expectedLaunchMode: "invite_only_small_cohort",
        workflowRunId: "42",
        workflowRunUrl: "https://github.com/example/repo/actions/runs/42",
        operatorName: "ops-admin",
        approverName: "launch-reviewer",
        recordedAt: "2026-04-16T11:33:00.000Z",
        dryRun: false,
        source: "managed_runner",
      },
      authoritativeOutcome: "pilot_go",
      recordedAt: "2026-04-16T11:33:00.000Z",
    };
    const latestHealthCapture = {
      schemaVersion: "phase_2_10_health_capture",
      environmentLabel: "staging",
      environmentTag: "staging-live",
      regionKey: "test-region",
      capturedAt: "2026-04-16T11:32:00.000Z",
      freshnessWindowMinutes: 20,
      backendHealth: {
        ok: true,
        service: "duet-backend",
        readiness: true,
        commitSha: "4191981",
        checkedAt: "2026-04-16T11:32:00.000Z",
      },
      protectedHealth: signoff.protectedHealth,
      pilotReadiness: {
        status: "green",
        recommendation: "pilot_go",
        reasons: [],
        effectiveMode: "waitlist_only",
        effectiveLabel: "Waitlist only",
        workerStatus: "healthy",
        cronStatus: "healthy",
        workerBacklogCount: 0,
        cronTaskCount: 1,
        moderationOpenCases: 0,
        reportsEscalated24h: 0,
        privacyBacklogCount: 0,
        watchWindow: "pre_activation",
        freezeRecommended: false,
      },
      notes: null,
      releaseMetadata: {
        releaseSha: "4191981",
        environmentLabel: "staging",
        expectedLaunchMode: "invite_only_small_cohort",
        workflowRunId: "42",
        workflowRunUrl: "https://github.com/example/repo/actions/runs/42",
        operatorName: "ops-admin",
        approverName: "launch-reviewer",
        recordedAt: "2026-04-16T11:32:00.000Z",
        dryRun: false,
        source: "managed_runner",
      },
    };
    const pilotHealthSnapshot = {
      readiness: {
        status: "green",
        recommendation: "pilot_go",
        reasons: [],
      },
      region: {
        effectiveMode: "waitlist_only",
        effectiveLabel: "Waitlist only",
      },
      operations: {
        worker: {
          status: "healthy",
          summary: "Worker healthy.",
          reasons: [],
          unpublishedCount: 0,
          failedCount: 0,
          oldestUnpublishedAgeMinutes: null,
          lastHeartbeatAt: "2026-04-16T11:59:00.000Z",
          lastProcessedJobAt: "2026-04-16T11:58:00.000Z",
        },
        cron: {
          status: "healthy",
          summary: "Cron healthy.",
          reasons: [],
          tasks: [
            {
              key: "pilot_kpi_refresh",
              label: "Pilot KPI refresh",
              status: "healthy",
              lastSuccessAt: "2026-04-16T11:00:00.000Z",
              lastAttemptAt: "2026-04-16T11:00:00.000Z",
              backlogCount: 0,
              errorCount: 0,
              staleMinutes: 10,
              summary: "Fresh.",
            },
          ],
        },
      },
      moderation: {
        openCases: 0,
        reportsEscalated24h: 0,
      },
      privacy: {
        dueCounts: {
          pendingDeletionRequests: 0,
          blockedDeletionRequests: 0,
          exportsDue: 1,
        },
      },
      watchMode: {
        currentWindow: "pre_activation",
        freezeRecommended: false,
      },
    };

    getPilotHealthSnapshotMock.mockResolvedValue(pilotHealthSnapshot);
    getLatestPilotDrillSummaryMock.mockResolvedValue({
      totalRequired: 6,
      completed: 6,
      failed: 0,
      missing: [],
      stale: [],
      items: [],
    });
    getLatestReleaseAttestationCaptureRecordMock.mockResolvedValue(null);
    getLatestReleaseEvidenceBundleMock.mockResolvedValue({
      generatedAt: "2026-04-16T11:35:00.000Z",
      latestSignoff: signoff,
      latestAttestation: null,
      latestHealthCapture,
      drillSummary: {
        totalRequired: 6,
        completed: 6,
        failed: 0,
        missing: [],
        stale: [],
        items: [],
      },
      latestActivation: null,
      latestFreeze: null,
      launchPosture: {
        status: "pilot_go",
        reason: null,
        commitSha: "4191981",
        environmentLabel: "staging",
        environmentTag: "staging-live",
        expectedLaunchMode: "invite_only_small_cohort",
        latestRecordedAt: "2026-04-16T11:33:00.000Z",
        eligibleForActivation: true,
        authoritativeOutcome: "pilot_go",
        dryRun: false,
        source: "managed_runner",
        workflowRunUrl: "https://github.com/example/repo/actions/runs/42",
      },
      activationGate: {
        allowed: true,
        blockers: [],
        staleAfterHours: 24,
        healthFreshnessMinutes: 20,
        requiredDrillMaxAgeHours: 168,
        latestSignoff: signoff,
        latestHealthCapture,
        drillSummary: {
          totalRequired: 6,
          completed: 6,
          failed: 0,
          missing: [],
          stale: [],
          items: [],
        },
      },
      decisionSummaryMarkdown: "# Release Decision Summary",
      blockerLedger: [],
    });
    getLatestReleaseHealthCaptureRecordMock.mockResolvedValue(latestHealthCapture);
    getLatestReleaseSignoffRecordMock.mockResolvedValue(signoff);
    getReleaseHealthFreshnessMinutesMock.mockReturnValue(20);
    recordPilotDrillEvidenceMock.mockResolvedValue(undefined);
    recordReleaseAttestationCaptureMock.mockResolvedValue(undefined);
    recordReleaseCohortEventMock.mockResolvedValue(undefined);
    recordReleaseHealthCaptureMock.mockResolvedValue(undefined);
    recordReleaseSignoffMock.mockResolvedValue(undefined);
    getRetentionHealthSnapshotMock.mockResolvedValue({});
    collectTrustRegistryIssuesMock.mockReturnValue([]);
    getTrustFeatureStatusesMock.mockReturnValue([]);
    adminAuditCreateMock.mockResolvedValue({});
    regionLaunchConfigUpdateMock.mockResolvedValue(updatedRegion);
    getRegionLaunchConfigMock.mockResolvedValue(region);
    getPilotActiveMemberCountMock.mockResolvedValue(0);
    getPilotNewMemberCountTodayMock.mockResolvedValue(0);
    buildLaunchControlPresetMock.mockImplementation((_inputRegion, effectiveMode) => {
      if (effectiveMode === "invite_only_small_cohort") {
        return {
          mode: "INVITE_ONLY",
          regionEnabled: true,
          admitsPaused: false,
          invitesPaused: false,
          newMemberDailyCap: 25,
          activeMemberCap: 25,
          fallbackMessage: null,
        };
      }
      if (effectiveMode === "pilot_paused") {
        return {
          mode: "WAITLIST_ONLY",
          regionEnabled: true,
          admitsPaused: true,
          invitesPaused: true,
          newMemberDailyCap: null,
          activeMemberCap: 10,
          fallbackMessage: "Pilot paused",
        };
      }
      return {
        mode: "WAITLIST_ONLY",
        regionEnabled: true,
        admitsPaused: true,
        invitesPaused: true,
        newMemberDailyCap: null,
        activeMemberCap: 10,
        fallbackMessage: "Waitlist only",
      };
    });
    summarizePilotLaunchStateMock.mockImplementation((inputRegion) => {
      if (inputRegion.mode === "INVITE_ONLY" && !inputRegion.invitesPaused && !inputRegion.admitsPaused) {
        return {
          effectiveMode: "invite_only_small_cohort",
          label: "Invite only",
          admissionsOpen: true,
          invitesOpen: true,
          reasons: [],
          thresholds: { smallCohortCap: 25 },
        };
      }
      if (inputRegion.admitsPaused && inputRegion.invitesPaused && inputRegion.fallbackMessage === "Pilot paused") {
        return {
          effectiveMode: "pilot_paused",
          label: "Pilot paused",
          admissionsOpen: false,
          invitesOpen: false,
          reasons: [],
          thresholds: { smallCohortCap: 25 },
        };
      }
      return {
        effectiveMode: "waitlist_only",
        label: "Waitlist only",
        admissionsOpen: false,
        invitesOpen: false,
        reasons: [],
        thresholds: { smallCohortCap: 25 },
      };
    });
    getFirstCohortActivationGateMock.mockResolvedValue({
      allowed: false,
      blockers: ["Latest signoff is not a real go."],
      staleAfterHours: 24,
      healthFreshnessMinutes: 20,
      requiredDrillMaxAgeHours: 168,
      latestSignoff: null,
      latestHealthCapture: null,
      drillSummary: {
        totalRequired: 6,
        completed: 0,
        failed: 0,
        missing: [
          "verification_vendor_outage",
          "report_spike",
          "waitlist_only_mode",
          "worker_cron_stopped",
          "mistaken_invite_flood",
          "purge_backlog",
        ],
        stale: [],
        items: [],
      },
    });
  });

  it("records operator attestation via backend capture route", async () => {
    const response = await request(app)
      .post("/api/admin/release/attestation")
      .send({
        environmentLabel: "staging",
        environmentTag: "staging-live",
        attestation: {
          operatorName: "ops-admin",
          operatorRole: "Launch operator",
          approverName: "launch-reviewer",
          approverRole: "Approver",
          commitSha: "4191981",
          apiUrlUsed: "https://api.verami.app",
          webUrlUsed: "https://intake.verami.app",
          startedAt: "2026-04-16T11:00:00.000Z",
          endedAt: "2026-04-16T11:15:00.000Z",
          correctUrlsConfirmed: true,
          correctLaunchModeConfirmed: true,
          goNoGoCriteriaAcknowledged: true,
          expectedLaunchMode: "invite_only_small_cohort",
          observedLaunchMode: "invite_only_small_cohort",
          notes: "Manual checks completed.",
          evidenceLinks: ["https://example.com/signoff"],
        },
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
      })
      .expect(200);

    expect(response.body.ok).toBe(true);
    expect(recordReleaseAttestationCaptureMock).toHaveBeenCalledTimes(1);
    expect(recordReleaseAttestationCaptureMock.mock.calls[0]?.[0]).toMatchObject({
      actor: "admin-test",
      requestId: "req-test",
      payload: {
        schemaVersion: "phase_2_10_attestation",
        environmentTag: "staging-live",
        releaseMetadata: {
          source: "admin_ui",
          dryRun: false,
        },
      },
    });
  });

  it("captures protected live health and stores the backend artifact", async () => {
    const response = await request(app)
      .post("/api/admin/release/health/capture")
      .send({
        environmentLabel: "staging",
        environmentTag: "staging-live",
        regionKey: "test-region",
        notes: "Protected health captured before signoff.",
      })
      .expect(200);

    expect(response.body.ok).toBe(true);
    expect(recordReleaseHealthCaptureMock).toHaveBeenCalledTimes(1);
    expect(recordReleaseHealthCaptureMock.mock.calls[0]?.[0]).toMatchObject({
      actor: "admin-test",
      payload: {
        schemaVersion: "phase_2_10_health_capture",
        environmentTag: "staging-live",
        freshnessWindowMinutes: 20,
        protectedHealth: {
          readinessStatus: "green",
          worker: { status: "green", backlogCount: 0 },
        },
        releaseMetadata: {
          source: "admin_ui",
          dryRun: false,
        },
      },
    });
  });

  it("blocks first cohort activation until the release gate is green", async () => {
    const response = await request(app)
      .post("/api/admin/pilot/test-region/controls")
      .send({ effectiveMode: "invite_only_small_cohort" })
      .expect(409);

    expect(response.body).toMatchObject({
      error: "pilot_activation_blocked",
      blockers: ["Latest signoff is not a real go."],
    });
    expect(regionLaunchConfigUpdateMock).not.toHaveBeenCalled();
    expect(getFirstCohortActivationGateMock).toHaveBeenCalledTimes(1);
  });

  it("exports the current launch posture", async () => {
    const response = await request(app).get("/api/admin/release/posture").expect(200);

    expect(response.body.item).toMatchObject({
      status: "pilot_go",
      environmentTag: "staging-live",
      expectedLaunchMode: "invite_only_small_cohort",
    });
  });

  it("reports the canonical Texas launch as public, enabled, unpaused, and uncapped", async () => {
    getRegionLaunchConfigMock.mockResolvedValueOnce({
      regionKey: "texas",
      name: "Dallas-Fort Worth",
      centerLat: 32.8,
      centerLng: -96.8,
      radiusMiles: 40,
      mode: "WAITLIST_ONLY",
      regionEnabled: false,
      admitsPaused: true,
      invitesPaused: true,
      newMemberDailyCap: 2,
      activeMemberCap: 10,
      fallbackMessage: "Pilot paused",
      autoPromoteEnabled: false,
      promoteCriteriaJson: null,
      zipPrefixesJson: ["750"],
      pilotCitiesJson: ["dallas"],
      updatedAt: new Date("2026-04-16T00:00:00.000Z"),
      updatedByAdminId: "old-admin",
    });
    getPilotHealthSnapshotMock.mockResolvedValueOnce({
      region: {
        regionKey: "texas",
        name: "Dallas-Fort Worth",
        mode: "WAITLIST_ONLY",
        regionEnabled: false,
        admitsPaused: true,
        invitesPaused: true,
        newMemberDailyCap: 2,
        activeMemberCap: 10,
        fallbackMessage: "Pilot paused",
        effectiveMode: "waitlist_only",
        effectiveLabel: "Waitlist only",
      },
      launch: {
        effectiveMode: "waitlist_only",
        effectiveLabel: "Waitlist only",
        admissionsOpen: false,
        invitesOpen: false,
        reasons: ["Launch gate is routing new demand to the waitlist."],
        suggestedPresets: [{ effectiveMode: "waitlist_only" }],
      },
    } as any);

    const response = await request(app).get("/api/admin/pilot/health?region=texas").expect(200);

    expect(response.body.item.region).toMatchObject({
      regionKey: "texas",
      name: "Texas",
      mode: "PUBLIC",
      regionEnabled: true,
      admitsPaused: false,
      invitesPaused: false,
      newMemberDailyCap: null,
      activeMemberCap: null,
      fallbackMessage: null,
    });
    expect(response.body.item.launch).toMatchObject({
      effectiveMode: "public_open",
      effectiveLabel: "Public open",
      admissionsOpen: true,
      invitesOpen: false,
      reasons: [],
      suggestedPresets: [],
    });
  });

  it.each([
    ["controls", { mode: "WAITLIST_ONLY" }],
    ["controls", { mode: "INVITE_ONLY" }],
    ["controls", { regionEnabled: false }],
    ["controls", { admitsPaused: true }],
    ["controls", { invitesPaused: true }],
    ["controls", { newMemberDailyCap: 1 }],
    ["controls", { activeMemberCap: 1 }],
  ])("rejects unsafe Texas %s mutation %j", async (route, body) => {
    const response = await request(app)
      .post(`/api/admin/pilot/texas/${route}`)
      .send(body)
      .expect(409);

    expect(response.body).toMatchObject({
      error: "TEXAS_PUBLIC_BETA_CONTROLS_LOCKED",
      regionKey: "texas",
    });
    expect(regionLaunchConfigUpdateMock).not.toHaveBeenCalled();
  });

  it("rejects Texas activation and freeze workflows before they can change controls", async () => {
    await request(app)
      .post("/api/admin/pilot/texas/activate-first-cohort")
      .send({
        confirmationText: "ACTIVATE FIRST COHORT TEXAS",
        reason: "The statewide beta is already open.",
      })
      .expect(409);
    await request(app)
      .post("/api/admin/pilot/dfw/freeze")
      .send({
        confirmationText: "FREEZE PILOT DFW",
        reason: "The statewide beta is already open.",
      })
      .expect(409);

    expect(regionLaunchConfigUpdateMock).not.toHaveBeenCalled();
    expect(recordReleaseCohortEventMock).not.toHaveBeenCalled();
  });

  it("keeps non-Texas launch controls available to operators", async () => {
    const response = await request(app)
      .post("/api/admin/pilot/test-region/controls")
      .send({
        mode: "WAITLIST_ONLY",
        regionEnabled: false,
        admitsPaused: true,
        invitesPaused: true,
        newMemberDailyCap: 1,
        activeMemberCap: 10,
      })
      .expect(200);

    expect(response.body.ok).toBe(true);
    expect(regionLaunchConfigUpdateMock).toHaveBeenCalledWith({
      where: { regionKey: "test-region" },
      data: expect.objectContaining({
        mode: "WAITLIST_ONLY",
        regionEnabled: false,
        admitsPaused: true,
        invitesPaused: true,
        newMemberDailyCap: 1,
        activeMemberCap: 10,
      }),
    });
  });

  it("requires explicit confirmation for first cohort activation", async () => {
    const response = await request(app)
      .post("/api/admin/pilot/test-region/activate-first-cohort")
      .send({
        confirmationText: "activate",
        reason: "Ready to launch",
      })
      .expect(400);

    expect(response.body).toMatchObject({
      error: "pilot_activation_confirmation_required",
      expectedConfirmation: "ACTIVATE FIRST COHORT TEST-REGION",
    });
    expect(regionLaunchConfigUpdateMock).not.toHaveBeenCalled();
  });

  it("activates the first cohort and records the event once the gate is green", async () => {
    getFirstCohortActivationGateMock.mockResolvedValueOnce({
      allowed: true,
      blockers: [],
      staleAfterHours: 24,
      healthFreshnessMinutes: 20,
      requiredDrillMaxAgeHours: 168,
      latestSignoff: await getLatestReleaseSignoffRecordMock(),
      latestHealthCapture: await getLatestReleaseHealthCaptureRecordMock(),
      drillSummary: await getLatestPilotDrillSummaryMock(),
    });

    const response = await request(app)
      .post("/api/admin/pilot/test-region/activate-first-cohort")
      .send({
        confirmationText: "ACTIVATE FIRST COHORT TEST-REGION",
        reason: "Launch coverage is staffed.",
      })
      .expect(200);

    expect(response.body.ok).toBe(true);
    expect(regionLaunchConfigUpdateMock).toHaveBeenCalledTimes(1);
    expect(recordReleaseCohortEventMock).toHaveBeenCalledTimes(1);
    expect(recordReleaseCohortEventMock.mock.calls[0]?.[0]).toMatchObject({
      actor: "admin-test",
      payload: {
        eventType: "activation",
        confirmationToken: "ACTIVATE FIRST COHORT TEST-REGION",
      },
    });
  });

  it("freezes the pilot through the explicit freeze route", async () => {
    const response = await request(app)
      .post("/api/admin/pilot/test-region/freeze")
      .send({
        confirmationText: "FREEZE PILOT TEST-REGION",
        reason: "Abort threshold crossed during watch.",
        targetMode: "pilot_paused",
      })
      .expect(200);

    expect(response.body.ok).toBe(true);
    expect(recordReleaseCohortEventMock).toHaveBeenCalledTimes(1);
    expect(recordReleaseCohortEventMock.mock.calls[0]?.[0]).toMatchObject({
      actor: "admin-test",
      payload: {
        eventType: "freeze",
        confirmationToken: "FREEZE PILOT TEST-REGION",
        reason: "Abort threshold crossed during watch.",
      },
    });
  });
});
