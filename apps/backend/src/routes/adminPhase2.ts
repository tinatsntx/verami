import express from "express";
import { z } from "zod";

import { asyncHandler } from "../middleware/errors";
import { validateResource } from "../middleware/validateResource";
import {
  addModerationCaseNote,
  applyModerationCaseAction,
  assignModerationCase,
  getModerationCaseDetail,
  listModerationCases,
  reopenModerationCase,
  resolveModerationCase,
  updateModerationCaseSeverity,
} from "../services/moderationCases";
import {
  buildLaunchControlPreset,
  type EffectivePilotMode,
  summarizePilotLaunchState,
} from "../services/launchControls";
import {
  getPilotActiveMemberCount,
  getPilotHealthSnapshot,
  getPilotNewMemberCountToday,
} from "../services/pilotHealth";
import {
  getFirstCohortActivationGate,
  getLatestReleaseAttestationCaptureRecord,
  getLatestReleaseEvidenceBundle,
  getLatestReleaseHealthCaptureRecord,
  getLatestReleaseSignoffRecord,
  getLatestPilotDrillSummary,
  getReleaseHealthFreshnessMinutes,
  recordPilotDrillEvidence,
  recordReleaseAttestationCapture,
  recordReleaseCohortEvent,
  recordReleaseHealthCapture,
  recordReleaseSignoff,
  type PilotDrillRecord,
  type ReleaseAttestationCaptureRecord,
  type ReleaseCohortEventRecord,
  type ReleaseHealthCaptureRecord,
  type ReleaseSignoffRecord,
} from "../services/releaseSignoff";
import { getRetentionHealthSnapshot } from "../services/retentionOps";
import { getRegionLaunchConfig } from "../services/launchConfig";
import { collectTrustRegistryIssues, getTrustFeatureStatuses } from "../services/trustRegistry";
import { prisma } from "../db/prisma";
import {
  normalizeLaunchRegionKey,
  TEXAS_LAUNCH_REGION_KEY,
  TEXAS_LAUNCH_REGION_NAME,
} from "../config/launchGate";
import { LaunchAccessMode, type RegionLaunchConfig } from "../prismaClient";

const router = express.Router();

const idParamSchema = z.object({ id: z.string().uuid().or(z.string().min(1)) });
const moderationListQuerySchema = z
  .object({
    bucket: z.enum(["all", "new", "open", "urgent", "resolved"]).optional(),
    status: z.string().trim().min(1).optional(),
    severity: z.string().trim().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .strict();
const assignSchema = z
  .object({
    assigneeAdminId: z.string().trim().min(1).nullable().optional(),
  })
  .strict();
const severitySchema = z
  .object({
    severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
const noteSchema = z
  .object({
    note: z.string().trim().min(1).max(2000),
  })
  .strict();
const actionSchema = z
  .object({
    action: z.enum(["note_only", "restrict_matching", "suspend_user", "reverify_user", "clear_restrictions"]),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
const resolveSchema = z
  .object({
    resolutionSummary: z.string().trim().min(3).max(2000),
  })
  .strict();
const reopenSchema = z
  .object({
    note: z.string().trim().max(500).optional(),
  })
  .strict();
const pilotHealthQuerySchema = z
  .object({
    region: z.string().trim().min(1).optional(),
  })
  .strict();
const regionParamSchema = z.object({ regionKey: z.string().trim().min(1) });
const pilotControlsSchema = z
  .object({
    effectiveMode: z
      .enum([
        "internal_only",
        "invite_only_small_cohort",
        "invite_only_expanded",
        "waitlist_only",
        "pilot_paused",
      ] satisfies [EffectivePilotMode, ...EffectivePilotMode[]])
      .optional(),
    mode: z.enum(["WAITLIST_ONLY", "INVITE_ONLY", "PUBLIC"]).optional(),
    regionEnabled: z.boolean().optional(),
    admitsPaused: z.boolean().optional(),
    invitesPaused: z.boolean().optional(),
    newMemberDailyCap: z.number().int().positive().nullable().optional(),
    activeMemberCap: z.number().int().positive().nullable().optional(),
    fallbackMessage: z.string().trim().max(240).nullable().optional(),
  })
  .strict();
const releaseCheckStatusSchema = z.enum(["passed", "failed", "skipped", "not_run"]);
const healthStatusSchema = z.enum(["green", "yellow", "red"]);
const pilotDrillStatusSchema = z.enum(["completed", "failed", "pending"]);
const releaseManualCheckSchema = z
  .object({
    status: releaseCheckStatusSchema,
    notes: z.string().trim().max(2000).nullable().optional(),
    evidenceLinks: z.array(z.string().trim().min(1).max(1000)).max(20).optional(),
  })
  .strict();
const releaseProtectedCronTaskSchema = z
  .object({
    key: z.string().trim().min(1).max(120),
    label: z.string().trim().min(1).max(200),
    status: healthStatusSchema,
    lastSuccessAt: z.string().datetime().nullable().optional(),
    lastAttemptAt: z.string().datetime().nullable().optional(),
    backlogCount: z.number().int().min(0),
    errorCount: z.number().int().min(0),
    staleMinutes: z.number().min(0).nullable().optional(),
    summary: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();
const releaseProtectedHealthSchema = z
  .object({
    readinessStatus: healthStatusSchema,
    readinessRecommendation: z.enum(["pilot_go", "pilot_go_with_restrictions", "no_go"]),
    readinessReasons: z.array(z.string().trim().min(1).max(500)).max(20),
    worker: z
      .object({
        status: healthStatusSchema,
        notes: z.string().trim().max(1000).nullable().optional(),
        summary: z.string().trim().max(1000).nullable().optional(),
        lastHeartbeatAt: z.string().datetime().nullable().optional(),
        lastProcessedJobAt: z.string().datetime().nullable().optional(),
        backlogCount: z.number().int().min(0),
        failedCount: z.number().int().min(0),
        oldestBacklogAgeMinutes: z.number().min(0).nullable().optional(),
      })
      .strict(),
    cron: z
      .object({
        status: healthStatusSchema,
        notes: z.string().trim().max(1000).nullable().optional(),
        summary: z.string().trim().max(1000).nullable().optional(),
        tasks: z.array(releaseProtectedCronTaskSchema).max(20),
      })
      .strict(),
  })
  .strict();
const releaseMetadataSchema = z
  .object({
    releaseSha: z.string().trim().min(7).max(120),
    environmentLabel: z.string().trim().min(1).max(120),
    expectedLaunchMode: z.string().trim().min(1).max(120),
    workflowRunId: z.string().trim().max(120).nullable().optional(),
    workflowRunUrl: z.string().trim().url().nullable().optional(),
    operatorName: z.string().trim().max(120).nullable().optional(),
    approverName: z.string().trim().max(120).nullable().optional(),
    recordedAt: z.string().datetime().optional(),
    dryRun: z.boolean().optional(),
    source: z.enum(["managed_runner", "admin_ui", "unknown"]).optional(),
  })
  .strict();
const releaseAttestationSchema = z
  .object({
    operatorName: z.string().trim().min(1).max(120),
    operatorRole: z.string().trim().max(120).nullable().optional(),
    approverName: z.string().trim().min(1).max(120),
    approverRole: z.string().trim().max(120).nullable().optional(),
    commitSha: z.string().trim().min(7).max(120),
    apiUrlUsed: z.string().trim().url(),
    webUrlUsed: z.string().trim().url(),
    startedAt: z.string().datetime(),
    endedAt: z.string().datetime(),
    correctUrlsConfirmed: z.boolean(),
    correctLaunchModeConfirmed: z.boolean(),
    goNoGoCriteriaAcknowledged: z.boolean(),
    expectedLaunchMode: z.string().trim().min(1).max(120),
    observedLaunchMode: z.string().trim().max(120).nullable().optional(),
    notes: z.string().trim().max(4000).nullable().optional(),
    evidenceLinks: z.array(z.string().trim().min(1).max(1000)).max(20).optional(),
  })
  .strict();
const releaseAttestationCaptureSchema = z
  .object({
    schemaVersion: z.enum(["phase_2_7_attestation", "phase_2_9_attestation", "phase_2_10_attestation"]).optional(),
    environmentLabel: z.string().trim().min(1).max(120),
    environmentTag: z.string().trim().min(1).max(120),
    recordedAt: z.string().datetime().optional(),
    attestation: releaseAttestationSchema,
    manualChecks: z
      .object({
        memberLoginLaunchGate: releaseManualCheckSchema,
        inviteWaitlistPath: releaseManualCheckSchema,
        verificationStatusSurface: releaseManualCheckSchema,
        privacyExport: releaseManualCheckSchema,
        privacyDeletion: releaseManualCheckSchema,
        reportToModerationCase: releaseManualCheckSchema,
        adminOpsVisibility: releaseManualCheckSchema,
        workerCronHealthVisibility: releaseManualCheckSchema,
        launchModeAuditTrail: releaseManualCheckSchema,
      })
      .strict(),
    releaseMetadata: releaseMetadataSchema.optional(),
  })
  .strict();
const requiredDrillRecordSchema = z
  .object({
    drillKey: z.enum([
      "verification_vendor_outage",
      "report_spike",
      "waitlist_only_mode",
      "worker_cron_stopped",
      "mistaken_invite_flood",
      "purge_backlog",
    ]),
    status: pilotDrillStatusSchema,
    environmentLabel: z.string().trim().min(1).max(120),
    environmentTag: z.string().trim().min(1).max(120),
    commitSha: z.string().trim().min(7).max(120),
    operatorName: z.string().trim().min(1).max(120),
    reviewerName: z.string().trim().min(1).max(120),
    startedAt: z.string().datetime().nullable().optional(),
    completedAt: z.string().datetime().nullable().optional(),
    triggerMethod: z.string().trim().min(1).max(1000),
    observedState: z.string().trim().min(1).max(2000),
    actionTaken: z.string().trim().min(1).max(2000),
    recoveryConfirmed: z.string().trim().min(1).max(2000),
    evidenceLinks: z.array(z.string().trim().min(1).max(1000)).max(20),
    followUpNotes: z.string().trim().max(2000).nullable().optional(),
    recordedAt: z.string().datetime(),
    releaseMetadata: releaseMetadataSchema.optional(),
  })
  .strict();
const releaseLiveEvidenceSchema = z
  .object({
    attestationSource: z.enum(["backend_capture", "file"]),
    attestationRecordedAt: z.string().datetime().nullable().optional(),
    healthCaptureRecordedAt: z.string().datetime().nullable().optional(),
    healthCaptureFreshUntil: z.string().datetime().nullable().optional(),
    healthCaptureActor: z.string().trim().max(120).nullable().optional(),
    healthCaptureEnvironmentTag: z.string().trim().max(120).nullable().optional(),
    drillSource: z.enum(["backend_capture", "file"]),
    requiredDrillMaxAgeHours: z.number().int().positive(),
    bundleJsonPath: z.string().trim().max(1000).nullable().optional(),
  })
  .strict();
const releaseSignoffSchema = z
  .object({
    schemaVersion: z.enum(["phase_2_7", "phase_2_8", "phase_2_9", "phase_2_10"]),
    reviewer: z.string().trim().min(1).max(120),
    environmentLabel: z.string().trim().min(1).max(120),
    environmentTag: z.string().trim().min(1).max(120),
    commitSha: z.string().trim().min(7).max(120),
    apiUrl: z.string().trim().url(),
    webUrl: z.string().trim().url(),
    migrationVersion: z.string().trim().min(1).max(120),
    attestation: releaseAttestationSchema,
    workerHealth: z
      .object({
        status: healthStatusSchema,
        notes: z.string().trim().max(1000).nullable().optional(),
        lastHeartbeatAt: z.string().datetime().nullable().optional(),
        lastProcessedJobAt: z.string().datetime().nullable().optional(),
        backlogCount: z.number().int().min(0),
        failedCount: z.number().int().min(0),
      })
      .strict(),
    cronHealth: z
      .object({
        status: healthStatusSchema,
        notes: z.string().trim().max(1000).nullable().optional(),
        staleTaskCount: z.number().int().min(0),
        taskCount: z.number().int().min(0),
      })
      .strict(),
    protectedHealth: releaseProtectedHealthSchema,
    commands: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(120),
            status: releaseCheckStatusSchema,
            output: z.string().max(10_000).nullable().optional(),
            required: z.boolean().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    manualChecks: z
      .object({
        memberLoginLaunchGate: releaseManualCheckSchema,
        inviteWaitlistPath: releaseManualCheckSchema,
        verificationStatusSurface: releaseManualCheckSchema,
        privacyExport: releaseManualCheckSchema,
        privacyDeletion: releaseManualCheckSchema,
        reportToModerationCase: releaseManualCheckSchema,
        adminOpsVisibility: releaseManualCheckSchema,
        workerCronHealthVisibility: releaseManualCheckSchema,
        launchModeAuditTrail: releaseManualCheckSchema,
      })
      .strict(),
    requiredDrills: z
      .object({
        totalRequired: z.number().int().min(0),
        completed: z.number().int().min(0),
        failed: z.number().int().min(0),
        missing: z.array(requiredDrillRecordSchema.shape.drillKey).max(20),
        stale: z.array(requiredDrillRecordSchema.shape.drillKey).max(20),
        items: z.array(requiredDrillRecordSchema).max(20),
      })
      .strict(),
    preflight: z
      .object({
        executedAt: z.string().datetime(),
        environmentTag: z.string().trim().min(1).max(120),
        expectedLaunchMode: z.string().trim().min(1).max(120),
        safeLiveTestingConfirmed: z.boolean(),
        safeDatabaseConfirmed: z.boolean(),
        requiredEnvironment: z.array(z.string().trim().min(1).max(240)).max(50),
        warnings: z.array(z.string().trim().min(1).max(500)).max(50),
        toolchain: z
          .object({
            requiredNode: z.string().trim().max(60).nullable().optional(),
            requiredNpm: z.string().trim().max(60).nullable().optional(),
            actualNode: z.string().trim().max(60).nullable().optional(),
            actualNpm: z.string().trim().max(60).nullable().optional(),
          })
          .strict(),
        worktree: z
          .object({
            clean: z.boolean(),
            dirtyPaths: z.array(z.string().trim().min(1).max(1000)).max(100),
            allowedDirtyPaths: z.array(z.string().trim().min(1).max(1000)).max(100),
            unauthorizedDirtyPaths: z.array(z.string().trim().min(1).max(1000)).max(100),
          })
          .strict()
          .optional(),
        repoProof: z
          .object({
            command: z.string().trim().min(1).max(200),
            artifactPath: z.string().trim().max(1000).nullable().optional(),
            commitSha: z.string().trim().max(120).nullable().optional(),
            recordedAt: z.string().datetime().nullable().optional(),
            passed: z.boolean(),
            commands: z
              .array(
                z
                  .object({
                    name: z.string().trim().min(1).max(120),
                    status: releaseCheckStatusSchema,
                    output: z.string().max(10_000).nullable().optional(),
                    required: z.boolean().optional(),
                  })
                  .strict(),
              )
              .max(20),
          })
          .strict()
          .optional(),
      })
      .strict(),
    recommendation: z.enum(["pilot_go", "pilot_go_with_restrictions", "no_go"]),
    authoritativeOutcome: z.enum(["pilot_go", "no_go/freeze", "awaiting_operator_dispatch"]).optional(),
    summary: z.string().trim().max(4000).nullable().optional(),
    liveEvidence: releaseLiveEvidenceSchema.nullable().optional(),
    releaseMetadata: releaseMetadataSchema.nullable().optional(),
    managedRunner: z
      .object({
        runnerType: z.enum(["managed", "local"]),
        environmentName: z.string().trim().max(120).nullable().optional(),
        workflowName: z.string().trim().max(240).nullable().optional(),
        workflowRunId: z.string().trim().max(120).nullable().optional(),
        workflowRunAttempt: z.string().trim().max(120).nullable().optional(),
        workflowRunUrl: z.string().trim().url().nullable().optional(),
      })
      .strict()
      .nullable()
      .optional(),
    recordedAt: z.string().datetime(),
  })
  .strict();
const releaseHealthCaptureRequestSchema = z
  .object({
    environmentLabel: z.string().trim().min(1).max(120),
    environmentTag: z.string().trim().min(1).max(120),
    regionKey: z.string().trim().min(1).max(120),
    notes: z.string().trim().max(2000).nullable().optional(),
    capturedAt: z.string().datetime().optional(),
    releaseMetadata: releaseMetadataSchema.optional(),
  })
  .strict();
const activateFirstCohortSchema = z
  .object({
    confirmationText: z.string().trim().min(1).max(120),
    reason: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();
const freezePilotSchema = z
  .object({
    confirmationText: z.string().trim().min(1).max(120),
    reason: z.string().trim().min(3).max(2000),
    targetMode: z.enum(["waitlist_only", "pilot_paused"]).optional(),
  })
  .strict();

function adminActor(req: express.Request): string {
  return ((req as any).adminUser as string | undefined) ?? "admin";
}

function requestId(req: express.Request): string | null {
  return ((req as any).requestId as string | undefined) ?? null;
}

function isTexasLaunchRegion(regionKey?: string | null): boolean {
  return normalizeLaunchRegionKey(regionKey) === TEXAS_LAUNCH_REGION_KEY;
}

function texasAdminControlsLockedResponse(regionKey: string) {
  return {
    error: "TEXAS_PUBLIC_BETA_CONTROLS_LOCKED",
    regionKey: TEXAS_LAUNCH_REGION_KEY,
    requestedRegionKey: regionKey,
    message: "Texas is a statewide public beta; launch controls are always enabled, unpaused, and uncapped.",
  };
}

function normalizeTexasAdminRegion(region: RegionLaunchConfig): RegionLaunchConfig {
  if (!isTexasLaunchRegion(region.regionKey)) {
    return region;
  }

  return {
    ...region,
    regionKey: TEXAS_LAUNCH_REGION_KEY,
    name: TEXAS_LAUNCH_REGION_NAME,
    mode: LaunchAccessMode.PUBLIC,
    regionEnabled: true,
    admitsPaused: false,
    invitesPaused: false,
    newMemberDailyCap: null,
    activeMemberCap: null,
    fallbackMessage: null,
  };
}

function normalizeTexasPilotHealthSnapshot(
  snapshot: Awaited<ReturnType<typeof getPilotHealthSnapshot>>,
): Awaited<ReturnType<typeof getPilotHealthSnapshot>> {
  if (!isTexasLaunchRegion(snapshot.region.regionKey)) {
    return snapshot;
  }

  return {
    ...snapshot,
    region: {
      ...snapshot.region,
      regionKey: TEXAS_LAUNCH_REGION_KEY,
      name: TEXAS_LAUNCH_REGION_NAME,
      mode: LaunchAccessMode.PUBLIC,
      regionEnabled: true,
      admitsPaused: false,
      invitesPaused: false,
      newMemberDailyCap: null,
      activeMemberCap: null,
      fallbackMessage: null,
    },
    launch: {
      ...snapshot.launch,
      effectiveMode: "public_open",
      effectiveLabel: "Public open",
      admissionsOpen: true,
      invitesOpen: false,
      reasons: [],
      suggestedPresets: [],
    },
  };
}

function pilotModeRank(mode: string): number {
  switch (mode) {
    case "pilot_paused":
      return 0;
    case "waitlist_only":
      return 1;
    case "internal_only":
      return 2;
    case "invite_only_small_cohort":
      return 3;
    case "invite_only_expanded":
      return 4;
    case "public_open":
      return 5;
    default:
      return 0;
  }
}

function requiresActivationGate(beforeMode: string, afterMode: string): boolean {
  return pilotModeRank(afterMode) >= pilotModeRank("invite_only_small_cohort") && pilotModeRank(afterMode) > pilotModeRank(beforeMode);
}

function toReleaseHealthStatus(value: string): "green" | "yellow" | "red" {
  if (value === "green" || value === "healthy") {
    return "green";
  }
  if (value === "yellow" || value === "watch") {
    return "yellow";
  }
  return "red";
}

function joinReasons(reasons: string[]): string | null {
  const filtered = reasons.map((reason) => reason.trim()).filter(Boolean);
  return filtered.length ? filtered.join(" | ") : null;
}

function normalizeManualCheck(check: {
  status?: "passed" | "failed" | "skipped" | "not_run";
  notes?: string | null;
  evidenceLinks?: string[];
}) {
  return {
    status: check.status ?? "not_run",
    notes: check.notes ?? null,
    evidenceLinks: check.evidenceLinks ?? [],
  };
}

function normalizeReleaseMetadata(
  value:
    | {
        releaseSha?: string;
        environmentLabel?: string;
        expectedLaunchMode?: string;
        workflowRunId?: string | null;
        workflowRunUrl?: string | null;
        operatorName?: string | null;
        approverName?: string | null;
        recordedAt?: string;
        dryRun?: boolean;
        source?: "managed_runner" | "admin_ui" | "unknown";
      }
    | null
    | undefined,
  fallback: {
    releaseSha: string;
    environmentLabel: string;
    expectedLaunchMode: string;
    workflowRunId?: string | null;
    workflowRunUrl?: string | null;
    operatorName?: string | null;
    approverName?: string | null;
    recordedAt: string;
    dryRun?: boolean;
    source: "managed_runner" | "admin_ui" | "unknown";
  },
) {
  return {
    releaseSha: value?.releaseSha ?? fallback.releaseSha,
    environmentLabel: value?.environmentLabel ?? fallback.environmentLabel,
    expectedLaunchMode: value?.expectedLaunchMode ?? fallback.expectedLaunchMode,
    workflowRunId: value?.workflowRunId ?? fallback.workflowRunId ?? null,
    workflowRunUrl: value?.workflowRunUrl ?? fallback.workflowRunUrl ?? null,
    operatorName: value?.operatorName ?? fallback.operatorName ?? null,
    approverName: value?.approverName ?? fallback.approverName ?? null,
    recordedAt: value?.recordedAt ?? fallback.recordedAt,
    dryRun: value?.dryRun ?? fallback.dryRun ?? false,
    source: value?.source ?? fallback.source,
  };
}

function backendCommitSha(): string | null {
  return (
    process.env.RENDER_GIT_COMMIT ??
    process.env.VERCEL_GIT_COMMIT_SHA ??
    process.env.COMMIT_SHA ??
    process.env.GIT_COMMIT_SHA ??
    null
  );
}

function activationConfirmationToken(regionKey: string): string {
  return `ACTIVATE FIRST COHORT ${regionKey.toUpperCase()}`;
}

function freezeConfirmationToken(regionKey: string): string {
  return `FREEZE PILOT ${regionKey.toUpperCase()}`;
}

async function writeAdminAudit(input: {
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  notes?: string | null;
}) {
  await prisma.adminAudit.create({
    data: {
      actor: input.actor,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      before: input.before == null ? undefined : (input.before as any),
      after: input.after == null ? undefined : (input.after as any),
      notes: input.notes ?? undefined,
    },
  });
}

function handleModerationError(error: unknown): never {
  if (error instanceof Error && error.message === "moderation_case_not_found") {
    const notFound = new Error("moderation_case_not_found");
    (notFound as any).statusCode = 404;
    throw notFound;
  }
  throw error;
}

router.get(
  "/trust/status",
  asyncHandler(async (_req, res) => {
    res.json({
      items: getTrustFeatureStatuses(process.env),
      issues: collectTrustRegistryIssues(process.env),
      checkedAt: new Date().toISOString(),
    });
  }),
);

router.get(
  "/moderation/cases",
  validateResource({ query: moderationListQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = moderationListQuerySchema.parse(req.query);
    const items = await listModerationCases(query);
    res.json({ items });
  }),
);

router.get(
  "/moderation/cases/:id",
  validateResource({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    try {
      const item = await getModerationCaseDetail(req.params.id);
      res.json({ item });
    } catch (error) {
      handleModerationError(error);
    }
  }),
);

router.post(
  "/moderation/cases/:id/assign",
  validateResource({ params: idParamSchema, body: assignSchema }),
  asyncHandler(async (req, res) => {
    try {
      const body = assignSchema.parse(req.body ?? {});
      const item = await assignModerationCase(
        req.params.id,
        adminActor(req),
        body.assigneeAdminId === undefined ? adminActor(req) : body.assigneeAdminId,
      );
      res.json({ ok: true, item });
    } catch (error) {
      handleModerationError(error);
    }
  }),
);

router.post(
  "/moderation/cases/:id/severity",
  validateResource({ params: idParamSchema, body: severitySchema }),
  asyncHandler(async (req, res) => {
    try {
      const body = severitySchema.parse(req.body ?? {});
      const item = await updateModerationCaseSeverity(req.params.id, adminActor(req), body.severity, body.note);
      res.json({ ok: true, item });
    } catch (error) {
      handleModerationError(error);
    }
  }),
);

router.post(
  "/moderation/cases/:id/note",
  validateResource({ params: idParamSchema, body: noteSchema }),
  asyncHandler(async (req, res) => {
    try {
      const body = noteSchema.parse(req.body ?? {});
      const item = await addModerationCaseNote(req.params.id, adminActor(req), body.note);
      res.json({ ok: true, item });
    } catch (error) {
      handleModerationError(error);
    }
  }),
);

router.post(
  "/moderation/cases/:id/action",
  validateResource({ params: idParamSchema, body: actionSchema }),
  asyncHandler(async (req, res) => {
    try {
      const body = actionSchema.parse(req.body ?? {});
      const item = await applyModerationCaseAction(req.params.id, adminActor(req), body.action, body.note);
      res.json({ ok: true, item });
    } catch (error) {
      handleModerationError(error);
    }
  }),
);

router.post(
  "/moderation/cases/:id/resolve",
  validateResource({ params: idParamSchema, body: resolveSchema }),
  asyncHandler(async (req, res) => {
    try {
      const body = resolveSchema.parse(req.body ?? {});
      const item = await resolveModerationCase(req.params.id, adminActor(req), body.resolutionSummary);
      res.json({ ok: true, item });
    } catch (error) {
      handleModerationError(error);
    }
  }),
);

router.post(
  "/moderation/cases/:id/reopen",
  validateResource({ params: idParamSchema, body: reopenSchema }),
  asyncHandler(async (req, res) => {
    try {
      const body = reopenSchema.parse(req.body ?? {});
      const item = await reopenModerationCase(req.params.id, adminActor(req), body.note);
      res.json({ ok: true, item });
    } catch (error) {
      handleModerationError(error);
    }
  }),
);

router.get(
  "/privacy/retention-health",
  asyncHandler(async (_req, res) => {
    res.json({
      item: await getRetentionHealthSnapshot(),
    });
  }),
);

router.get(
  "/pilot/health",
  validateResource({ query: pilotHealthQuerySchema }),
  asyncHandler(async (req, res) => {
    const regionKey = pilotHealthQuerySchema.parse(req.query).region;
    const region = normalizeTexasAdminRegion(await getRegionLaunchConfig(regionKey));
    res.json({
      item: normalizeTexasPilotHealthSnapshot(await getPilotHealthSnapshot(region)),
    });
  }),
);

router.get(
  "/release/attestation/latest",
  asyncHandler(async (_req, res) => {
    res.json({
      item: await getLatestReleaseAttestationCaptureRecord(),
    });
  }),
);

router.get(
  "/release/posture",
  asyncHandler(async (_req, res) => {
    res.json({
      item: (await getLatestReleaseEvidenceBundle()).launchPosture,
    });
  }),
);

router.post(
  "/release/attestation",
  validateResource({ body: releaseAttestationCaptureSchema }),
  asyncHandler(async (req, res) => {
    const payload = releaseAttestationCaptureSchema.parse(req.body ?? {});
    const recordedAt = payload.recordedAt ?? new Date().toISOString();
    const item: ReleaseAttestationCaptureRecord = {
      schemaVersion: "phase_2_10_attestation",
      environmentLabel: payload.environmentLabel,
      environmentTag: payload.environmentTag,
      recordedAt,
      attestation: {
        operatorName: payload.attestation.operatorName,
        operatorRole: payload.attestation.operatorRole ?? null,
        approverName: payload.attestation.approverName,
        approverRole: payload.attestation.approverRole ?? null,
        commitSha: payload.attestation.commitSha,
        apiUrlUsed: payload.attestation.apiUrlUsed,
        webUrlUsed: payload.attestation.webUrlUsed,
        startedAt: payload.attestation.startedAt,
        endedAt: payload.attestation.endedAt,
        correctUrlsConfirmed: payload.attestation.correctUrlsConfirmed,
        correctLaunchModeConfirmed: payload.attestation.correctLaunchModeConfirmed,
        goNoGoCriteriaAcknowledged: payload.attestation.goNoGoCriteriaAcknowledged,
        expectedLaunchMode: payload.attestation.expectedLaunchMode,
        observedLaunchMode: payload.attestation.observedLaunchMode ?? null,
        notes: payload.attestation.notes ?? null,
        evidenceLinks: payload.attestation.evidenceLinks ?? [],
      },
      manualChecks: {
        memberLoginLaunchGate: normalizeManualCheck(payload.manualChecks.memberLoginLaunchGate),
        inviteWaitlistPath: normalizeManualCheck(payload.manualChecks.inviteWaitlistPath),
        verificationStatusSurface: normalizeManualCheck(payload.manualChecks.verificationStatusSurface),
        privacyExport: normalizeManualCheck(payload.manualChecks.privacyExport),
        privacyDeletion: normalizeManualCheck(payload.manualChecks.privacyDeletion),
        reportToModerationCase: normalizeManualCheck(payload.manualChecks.reportToModerationCase),
        adminOpsVisibility: normalizeManualCheck(payload.manualChecks.adminOpsVisibility),
        workerCronHealthVisibility: normalizeManualCheck(payload.manualChecks.workerCronHealthVisibility),
        launchModeAuditTrail: normalizeManualCheck(payload.manualChecks.launchModeAuditTrail),
      },
      releaseMetadata: normalizeReleaseMetadata(payload.releaseMetadata, {
        releaseSha: payload.attestation.commitSha,
        environmentLabel: payload.environmentLabel,
        expectedLaunchMode: payload.attestation.expectedLaunchMode,
        operatorName: payload.attestation.operatorName,
        approverName: payload.attestation.approverName,
        recordedAt,
        source: "admin_ui",
      }),
    };

    await recordReleaseAttestationCapture({
      actor: adminActor(req),
      payload: item,
      requestId: requestId(req),
    });

    res.json({
      ok: true,
      item,
    });
  }),
);

router.get(
  "/release/health/latest",
  asyncHandler(async (_req, res) => {
    res.json({
      item: await getLatestReleaseHealthCaptureRecord(),
    });
  }),
);

router.post(
  "/release/health/capture",
  validateResource({ body: releaseHealthCaptureRequestSchema }),
  asyncHandler(async (req, res) => {
    const payload = releaseHealthCaptureRequestSchema.parse(req.body ?? {});
    const region = normalizeTexasAdminRegion(await getRegionLaunchConfig(payload.regionKey));
    const snapshot = normalizeTexasPilotHealthSnapshot(await getPilotHealthSnapshot(region));
    const capturedAt = payload.capturedAt ?? new Date().toISOString();
    const item: ReleaseHealthCaptureRecord = {
      schemaVersion: "phase_2_10_health_capture",
      environmentLabel: payload.environmentLabel,
      environmentTag: payload.environmentTag,
      regionKey: region.regionKey,
      capturedAt,
      freshnessWindowMinutes: getReleaseHealthFreshnessMinutes(),
      backendHealth: {
        ok: true,
        service: "duet-backend",
        readiness: true,
        commitSha: backendCommitSha(),
        checkedAt: capturedAt,
      },
      protectedHealth: {
        readinessStatus: snapshot.readiness.status,
        readinessRecommendation: snapshot.readiness.recommendation,
        readinessReasons: snapshot.readiness.reasons,
        worker: {
          status: toReleaseHealthStatus(snapshot.operations.worker.status),
          notes: joinReasons(snapshot.operations.worker.reasons),
          summary: snapshot.operations.worker.summary,
          lastHeartbeatAt: snapshot.operations.worker.lastHeartbeatAt,
          lastProcessedJobAt: snapshot.operations.worker.lastProcessedJobAt,
          backlogCount: snapshot.operations.worker.unpublishedCount,
          failedCount: snapshot.operations.worker.failedCount,
          oldestBacklogAgeMinutes: snapshot.operations.worker.oldestUnpublishedAgeMinutes,
        },
        cron: {
          status: toReleaseHealthStatus(snapshot.operations.cron.status),
          notes: joinReasons(snapshot.operations.cron.reasons),
          summary: snapshot.operations.cron.summary,
          tasks: snapshot.operations.cron.tasks.map((task) => ({
            key: task.key,
            label: task.label,
            status: toReleaseHealthStatus(task.status),
            lastSuccessAt: task.lastSuccessAt,
            lastAttemptAt: task.lastAttemptAt,
            backlogCount: task.backlogCount,
            errorCount: task.errorCount,
            staleMinutes: task.staleMinutes,
            summary: task.summary,
          })),
        },
      },
      pilotReadiness: {
        status: snapshot.readiness.status,
        recommendation: snapshot.readiness.recommendation,
        reasons: snapshot.readiness.reasons,
        effectiveMode: snapshot.region.effectiveMode,
        effectiveLabel: snapshot.region.effectiveLabel,
        workerStatus: snapshot.operations.worker.status,
        cronStatus: snapshot.operations.cron.status,
        workerBacklogCount: snapshot.operations.worker.unpublishedCount,
        cronTaskCount: snapshot.operations.cron.tasks.length,
        moderationOpenCases: snapshot.moderation.openCases,
        reportsEscalated24h: snapshot.moderation.reportsEscalated24h,
        privacyBacklogCount:
          snapshot.privacy.dueCounts.pendingDeletionRequests +
          snapshot.privacy.dueCounts.blockedDeletionRequests +
          snapshot.privacy.dueCounts.exportsDue,
        watchWindow: snapshot.watchMode.currentWindow,
        freezeRecommended: snapshot.watchMode.freezeRecommended,
      },
      notes: payload.notes ?? null,
      releaseMetadata: normalizeReleaseMetadata(payload.releaseMetadata, {
        releaseSha: payload.releaseMetadata?.releaseSha ?? backendCommitSha() ?? "unknown",
        environmentLabel: payload.environmentLabel,
        expectedLaunchMode: payload.releaseMetadata?.expectedLaunchMode ?? snapshot.region.effectiveMode,
        workflowRunId: payload.releaseMetadata?.workflowRunId ?? null,
        workflowRunUrl: payload.releaseMetadata?.workflowRunUrl ?? null,
        operatorName: payload.releaseMetadata?.operatorName ?? adminActor(req),
        approverName: payload.releaseMetadata?.approverName ?? null,
        recordedAt: capturedAt,
        dryRun: payload.releaseMetadata?.dryRun ?? false,
        source: payload.releaseMetadata?.source ?? "admin_ui",
      }),
    };

    await recordReleaseHealthCapture({
      actor: adminActor(req),
      payload: item,
      requestId: requestId(req),
    });

    res.json({
      ok: true,
      item,
    });
  }),
);

router.get(
  "/release/evidence",
  asyncHandler(async (_req, res) => {
    res.json({
      item: await getLatestReleaseEvidenceBundle(),
    });
  }),
);

router.get(
  "/release/signoff/latest",
  asyncHandler(async (_req, res) => {
    res.json({
      item: await getLatestReleaseSignoffRecord(),
    });
  }),
);

router.get(
  "/release/drills",
  asyncHandler(async (_req, res) => {
    res.json({
      item: await getLatestPilotDrillSummary(),
    });
  }),
);

router.post(
  "/release/drills",
  validateResource({ body: requiredDrillRecordSchema }),
  asyncHandler(async (req, res) => {
    const payload = requiredDrillRecordSchema.parse(req.body ?? {});
    const item: PilotDrillRecord = {
      drillKey: payload.drillKey,
      status: payload.status,
      environmentLabel: payload.environmentLabel,
      environmentTag: payload.environmentTag,
      commitSha: payload.commitSha,
      operatorName: payload.operatorName,
      reviewerName: payload.reviewerName,
      startedAt: payload.startedAt ?? payload.recordedAt,
      completedAt: payload.completedAt ?? payload.recordedAt,
      triggerMethod: payload.triggerMethod,
      observedState: payload.observedState,
      actionTaken: payload.actionTaken,
      recoveryConfirmed: payload.recoveryConfirmed,
      evidenceLinks: payload.evidenceLinks,
      followUpNotes: payload.followUpNotes ?? null,
      recordedAt: payload.recordedAt,
      releaseMetadata: normalizeReleaseMetadata(payload.releaseMetadata, {
        releaseSha: payload.commitSha,
        environmentLabel: payload.environmentLabel,
        expectedLaunchMode: payload.releaseMetadata?.expectedLaunchMode ?? "unknown",
        operatorName: payload.operatorName,
        approverName: payload.reviewerName,
        recordedAt: payload.recordedAt,
        dryRun: payload.releaseMetadata?.dryRun ?? false,
        source: payload.releaseMetadata?.source ?? "admin_ui",
      }),
    };
    await recordPilotDrillEvidence({
      actor: adminActor(req),
      payload: item,
      requestId: requestId(req),
    });
    res.json({
      ok: true,
      item,
    });
  }),
);

router.post(
  "/release/signoff",
  validateResource({ body: releaseSignoffSchema }),
  asyncHandler(async (req, res) => {
    const payload = releaseSignoffSchema.parse(req.body ?? {});
    const item: ReleaseSignoffRecord = {
      ...(payload as ReleaseSignoffRecord),
      releaseMetadata: normalizeReleaseMetadata(payload.releaseMetadata, {
        releaseSha: payload.commitSha,
        environmentLabel: payload.environmentLabel,
        expectedLaunchMode: payload.preflight.expectedLaunchMode,
        workflowRunId:
          payload.releaseMetadata?.workflowRunId ?? payload.managedRunner?.workflowRunId ?? null,
        workflowRunUrl:
          payload.releaseMetadata?.workflowRunUrl ?? payload.managedRunner?.workflowRunUrl ?? null,
        operatorName: payload.attestation.operatorName,
        approverName: payload.attestation.approverName,
        recordedAt: payload.recordedAt,
        dryRun: payload.releaseMetadata?.dryRun ?? false,
        source:
          payload.releaseMetadata?.source ??
          (payload.managedRunner?.runnerType === "managed" ? "managed_runner" : "admin_ui"),
      }),
      authoritativeOutcome:
        payload.authoritativeOutcome ??
        (payload.releaseMetadata?.dryRun ? "awaiting_operator_dispatch" : payload.recommendation === "pilot_go" ? "pilot_go" : "no_go/freeze"),
    };
    await recordReleaseSignoff({
      actor: adminActor(req),
      payload: item,
      requestId: requestId(req),
    });
    res.json({
      ok: true,
      item,
    });
  }),
);

router.post(
  "/pilot/:regionKey/activate-first-cohort",
  validateResource({ params: regionParamSchema, body: activateFirstCohortSchema }),
  asyncHandler(async (req, res) => {
    const { regionKey } = regionParamSchema.parse(req.params);
    const payload = activateFirstCohortSchema.parse(req.body ?? {});
    if (isTexasLaunchRegion(regionKey)) {
      return res.status(409).json(texasAdminControlsLockedResponse(regionKey));
    }
    const expectedConfirmation = activationConfirmationToken(regionKey);

    if (payload.confirmationText !== expectedConfirmation) {
      return res.status(400).json({
        error: "pilot_activation_confirmation_required",
        expectedConfirmation,
      });
    }

    const actor = adminActor(req);
    const region = await getRegionLaunchConfig(regionKey);
    const [activeMembers, newMembersToday, gate] = await Promise.all([
      getPilotActiveMemberCount(region.regionKey),
      getPilotNewMemberCountToday(region.regionKey),
      getFirstCohortActivationGate(),
    ]);
    const beforeLaunch = summarizePilotLaunchState(region, { activeMembers, newMembersToday });

    if (!gate.allowed) {
      return res.status(409).json({
        error: "pilot_activation_blocked",
        blockers: gate.blockers,
        latestSignoff: gate.latestSignoff,
        latestHealthCapture: gate.latestHealthCapture,
        drills: gate.drillSummary,
      });
    }

    const preset = buildLaunchControlPreset(region, "invite_only_small_cohort");
    const updated = await prisma.regionLaunchConfig.update({
      where: { regionKey: region.regionKey },
      data: {
        mode: preset.mode,
        regionEnabled: preset.regionEnabled,
        admitsPaused: preset.admitsPaused,
        invitesPaused: preset.invitesPaused,
        newMemberDailyCap: preset.newMemberDailyCap,
        activeMemberCap: preset.activeMemberCap,
        fallbackMessage: preset.fallbackMessage,
        updatedByAdminId: actor,
      },
    });
    const afterLaunch = summarizePilotLaunchState(updated, { activeMembers, newMembersToday });
    const recordedAt = new Date().toISOString();
    const event: ReleaseCohortEventRecord = {
      schemaVersion: "phase_2_10_cohort_event",
      eventType: "activation",
      environmentLabel: gate.latestSignoff?.environmentLabel ?? region.name,
      regionKey: region.regionKey,
      effectiveModeBefore: beforeLaunch.effectiveMode,
      effectiveModeAfter: afterLaunch.effectiveMode,
      cohortSizeCap: updated.activeMemberCap ?? null,
      confirmationToken: expectedConfirmation,
      reason: payload.reason ?? null,
      linkedSignoffCommitSha: gate.latestSignoff?.commitSha ?? null,
      linkedSignoffRecordedAt: gate.latestSignoff?.recordedAt ?? null,
      linkedHealthCaptureAt: gate.latestHealthCapture?.capturedAt ?? null,
      recordedAt,
      releaseMetadata: normalizeReleaseMetadata(gate.latestSignoff?.releaseMetadata, {
        releaseSha: gate.latestSignoff?.commitSha ?? "unknown",
        environmentLabel: gate.latestSignoff?.environmentLabel ?? region.name,
        expectedLaunchMode: gate.latestSignoff?.preflight.expectedLaunchMode ?? "invite_only_small_cohort",
        workflowRunId: gate.latestSignoff?.releaseMetadata?.workflowRunId ?? null,
        workflowRunUrl: gate.latestSignoff?.releaseMetadata?.workflowRunUrl ?? null,
        operatorName: gate.latestSignoff?.attestation.operatorName ?? adminActor(req),
        approverName: gate.latestSignoff?.attestation.approverName ?? null,
        recordedAt,
        dryRun: false,
        source: "admin_ui",
      }),
    };

    await Promise.all([
      recordReleaseCohortEvent({
        actor,
        payload: event,
        requestId: requestId(req),
      }),
      writeAdminAudit({
        actor,
        action: "launch.controls.update",
        entityType: "region_launch_config",
        entityId: updated.regionKey,
        before: region,
        after: {
          ...updated,
          effectiveMode: afterLaunch.effectiveMode,
          effectiveLabel: afterLaunch.label,
        },
        notes:
          [
            requestId(req),
            "preset=invite_only_small_cohort",
            `before=${beforeLaunch.effectiveMode}`,
            `after=${afterLaunch.effectiveMode}`,
            `confirmation=${expectedConfirmation}`,
          ]
            .filter(Boolean)
            .join(" | "),
      }),
    ]);

    res.json({
      ok: true,
      item: {
        ...updated,
        effectiveMode: afterLaunch.effectiveMode,
        effectiveLabel: afterLaunch.label,
      },
      event,
    });
  }),
);

router.post(
  "/pilot/:regionKey/freeze",
  validateResource({ params: regionParamSchema, body: freezePilotSchema }),
  asyncHandler(async (req, res) => {
    const { regionKey } = regionParamSchema.parse(req.params);
    const payload = freezePilotSchema.parse(req.body ?? {});
    if (isTexasLaunchRegion(regionKey)) {
      return res.status(409).json(texasAdminControlsLockedResponse(regionKey));
    }
    const expectedConfirmation = freezeConfirmationToken(regionKey);

    if (payload.confirmationText !== expectedConfirmation) {
      return res.status(400).json({
        error: "pilot_freeze_confirmation_required",
        expectedConfirmation,
      });
    }

    const actor = adminActor(req);
    const region = await getRegionLaunchConfig(regionKey);
    const [activeMembers, newMembersToday, latestSignoff, latestHealthCapture] = await Promise.all([
      getPilotActiveMemberCount(region.regionKey),
      getPilotNewMemberCountToday(region.regionKey),
      getLatestReleaseSignoffRecord(),
      getLatestReleaseHealthCaptureRecord(),
    ]);
    const beforeLaunch = summarizePilotLaunchState(region, { activeMembers, newMembersToday });
    const preset = buildLaunchControlPreset(
      region,
      payload.targetMode === "pilot_paused" ? "pilot_paused" : "waitlist_only",
    );
    const updated = await prisma.regionLaunchConfig.update({
      where: { regionKey: region.regionKey },
      data: {
        mode: preset.mode,
        regionEnabled: preset.regionEnabled,
        admitsPaused: preset.admitsPaused,
        invitesPaused: preset.invitesPaused,
        newMemberDailyCap: preset.newMemberDailyCap,
        activeMemberCap: preset.activeMemberCap,
        fallbackMessage: preset.fallbackMessage,
        updatedByAdminId: actor,
      },
    });
    const afterLaunch = summarizePilotLaunchState(updated, { activeMembers, newMembersToday });
    const recordedAt = new Date().toISOString();
    const event: ReleaseCohortEventRecord = {
      schemaVersion: "phase_2_10_cohort_event",
      eventType: "freeze",
      environmentLabel: latestSignoff?.environmentLabel ?? region.name,
      regionKey: region.regionKey,
      effectiveModeBefore: beforeLaunch.effectiveMode,
      effectiveModeAfter: afterLaunch.effectiveMode,
      cohortSizeCap: updated.activeMemberCap ?? null,
      confirmationToken: expectedConfirmation,
      reason: payload.reason,
      linkedSignoffCommitSha: latestSignoff?.commitSha ?? null,
      linkedSignoffRecordedAt: latestSignoff?.recordedAt ?? null,
      linkedHealthCaptureAt: latestHealthCapture?.capturedAt ?? null,
      recordedAt,
      releaseMetadata: normalizeReleaseMetadata(latestSignoff?.releaseMetadata, {
        releaseSha: latestSignoff?.commitSha ?? "unknown",
        environmentLabel: latestSignoff?.environmentLabel ?? region.name,
        expectedLaunchMode: latestSignoff?.preflight.expectedLaunchMode ?? afterLaunch.effectiveMode,
        workflowRunId: latestSignoff?.releaseMetadata?.workflowRunId ?? null,
        workflowRunUrl: latestSignoff?.releaseMetadata?.workflowRunUrl ?? null,
        operatorName: latestSignoff?.attestation.operatorName ?? adminActor(req),
        approverName: latestSignoff?.attestation.approverName ?? null,
        recordedAt,
        dryRun: false,
        source: "admin_ui",
      }),
    };

    await Promise.all([
      recordReleaseCohortEvent({
        actor,
        payload: event,
        requestId: requestId(req),
      }),
      writeAdminAudit({
        actor,
        action: "launch.controls.update",
        entityType: "region_launch_config",
        entityId: updated.regionKey,
        before: region,
        after: {
          ...updated,
          effectiveMode: afterLaunch.effectiveMode,
          effectiveLabel: afterLaunch.label,
        },
        notes:
          [
            requestId(req),
            `preset=${payload.targetMode ?? "waitlist_only"}`,
            `before=${beforeLaunch.effectiveMode}`,
            `after=${afterLaunch.effectiveMode}`,
            `confirmation=${expectedConfirmation}`,
            `reason=${payload.reason}`,
          ]
            .filter(Boolean)
            .join(" | "),
      }),
    ]);

    res.json({
      ok: true,
      item: {
        ...updated,
        effectiveMode: afterLaunch.effectiveMode,
        effectiveLabel: afterLaunch.label,
      },
      event,
    });
  }),
);

router.post(
  "/pilot/:regionKey/controls",
  validateResource({ params: regionParamSchema, body: pilotControlsSchema }),
  asyncHandler(async (req, res) => {
    const { regionKey } = regionParamSchema.parse(req.params);
    const payload = pilotControlsSchema.parse(req.body ?? {});
    if (isTexasLaunchRegion(regionKey)) {
      return res.status(409).json(texasAdminControlsLockedResponse(regionKey));
    }
    const actor = adminActor(req);
    const region = await getRegionLaunchConfig(regionKey);
    const [activeMembers, newMembersToday] = await Promise.all([
      getPilotActiveMemberCount(region.regionKey),
      getPilotNewMemberCountToday(region.regionKey),
    ]);
    const beforeLaunch = summarizePilotLaunchState(region, { activeMembers, newMembersToday });
    const preset = payload.effectiveMode ? buildLaunchControlPreset(region, payload.effectiveMode) : null;
    const candidateRegion = {
      ...region,
      mode: payload.mode ?? preset?.mode ?? region.mode,
      regionEnabled: payload.regionEnabled ?? preset?.regionEnabled ?? region.regionEnabled,
      admitsPaused: payload.admitsPaused ?? preset?.admitsPaused ?? region.admitsPaused,
      invitesPaused: payload.invitesPaused ?? preset?.invitesPaused ?? region.invitesPaused,
      newMemberDailyCap:
        payload.newMemberDailyCap === undefined
          ? preset?.newMemberDailyCap ?? region.newMemberDailyCap
          : payload.newMemberDailyCap,
      activeMemberCap:
        payload.activeMemberCap === undefined
          ? preset?.activeMemberCap ?? region.activeMemberCap
          : payload.activeMemberCap,
      fallbackMessage:
        payload.fallbackMessage === undefined
          ? preset?.fallbackMessage ?? region.fallbackMessage
          : payload.fallbackMessage?.trim() || null,
    };
    const afterLaunchPreview = summarizePilotLaunchState(candidateRegion, { activeMembers, newMembersToday });

    if (requiresActivationGate(beforeLaunch.effectiveMode, afterLaunchPreview.effectiveMode)) {
      const gate = await getFirstCohortActivationGate();
      if (!gate.allowed) {
        return res.status(409).json({
          error: "pilot_activation_blocked",
          blockers: gate.blockers,
          latestSignoff: gate.latestSignoff,
          latestHealthCapture: gate.latestHealthCapture,
          drills: gate.drillSummary,
        });
      }

      return res.status(409).json({
        error: "pilot_activation_requires_explicit_route",
        message: "Use the explicit activate-first-cohort workflow so the confirmation text and event record are captured.",
        expectedConfirmation: activationConfirmationToken(regionKey),
        latestSignoff: gate.latestSignoff,
        latestHealthCapture: gate.latestHealthCapture,
        drills: gate.drillSummary,
      });
    }

    const updated = await prisma.regionLaunchConfig.update({
      where: { regionKey: region.regionKey },
      data: {
        mode: payload.mode ?? preset?.mode ?? undefined,
        regionEnabled: payload.regionEnabled ?? preset?.regionEnabled,
        admitsPaused: payload.admitsPaused ?? preset?.admitsPaused,
        invitesPaused: payload.invitesPaused ?? preset?.invitesPaused,
        newMemberDailyCap:
          payload.newMemberDailyCap === undefined ? preset?.newMemberDailyCap ?? undefined : payload.newMemberDailyCap,
        activeMemberCap:
          payload.activeMemberCap === undefined ? preset?.activeMemberCap ?? undefined : payload.activeMemberCap,
        fallbackMessage:
          payload.fallbackMessage === undefined
            ? preset?.fallbackMessage ?? undefined
            : payload.fallbackMessage?.trim() || null,
        updatedByAdminId: actor,
      },
    });
    const afterLaunch = summarizePilotLaunchState(updated, { activeMembers, newMembersToday });

    await writeAdminAudit({
      actor,
      action: "launch.controls.update",
      entityType: "region_launch_config",
      entityId: updated.regionKey,
      before: region,
      after: {
        ...updated,
        effectiveMode: afterLaunch.effectiveMode,
        effectiveLabel: afterLaunch.label,
      },
      notes:
        [
          requestId(req),
          payload.effectiveMode ? `preset=${payload.effectiveMode}` : null,
          `before=${beforeLaunch.effectiveMode}`,
          `after=${afterLaunch.effectiveMode}`,
        ]
          .filter(Boolean)
          .join(" | "),
    });

    res.json({
      ok: true,
      item: {
        ...updated,
        effectiveMode: afterLaunch.effectiveMode,
        effectiveLabel: afterLaunch.label,
      },
    });
  }),
);

export { router as adminPhase2Router };
