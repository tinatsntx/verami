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
  getLatestReleaseSignoffRecordMock,
  recordPilotDrillEvidenceMock,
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
  getLatestReleaseSignoffRecordMock: vi.fn(),
  recordPilotDrillEvidenceMock: vi.fn(),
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
  getLatestReleaseSignoffRecord: getLatestReleaseSignoffRecordMock,
  recordPilotDrillEvidence: recordPilotDrillEvidenceMock,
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

    getPilotHealthSnapshotMock.mockResolvedValue({});
    getLatestPilotDrillSummaryMock.mockResolvedValue({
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
      items: [],
    });
    getLatestReleaseSignoffRecordMock.mockResolvedValue(null);
    recordPilotDrillEvidenceMock.mockResolvedValue(undefined);
    recordReleaseSignoffMock.mockResolvedValue(undefined);
    getRetentionHealthSnapshotMock.mockResolvedValue({});
    collectTrustRegistryIssuesMock.mockReturnValue([]);
    getTrustFeatureStatusesMock.mockReturnValue([]);
    adminAuditCreateMock.mockResolvedValue({});
    regionLaunchConfigUpdateMock.mockResolvedValue({});

    getRegionLaunchConfigMock.mockResolvedValue({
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
    });
    getPilotActiveMemberCountMock.mockResolvedValue(0);
    getPilotNewMemberCountTodayMock.mockResolvedValue(0);
    buildLaunchControlPresetMock.mockImplementation((_region, effectiveMode) => {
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
    summarizePilotLaunchStateMock.mockImplementation((region) => {
      if (region.mode === "INVITE_ONLY" && !region.invitesPaused && !region.admitsPaused) {
        return {
          effectiveMode: "invite_only_small_cohort",
          label: "Invite only",
          admissionsOpen: true,
          invitesOpen: true,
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
      latestSignoff: null,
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
        items: [],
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
});
