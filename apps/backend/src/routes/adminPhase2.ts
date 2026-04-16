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
  getLatestReleaseSignoffRecord,
  recordReleaseSignoff,
  type ReleaseSignoffRecord,
} from "../services/releaseSignoff";
import { getRetentionHealthSnapshot } from "../services/retentionOps";
import { getRegionLaunchConfig } from "../services/launchConfig";
import { collectTrustRegistryIssues, getTrustFeatureStatuses } from "../services/trustRegistry";
import { prisma } from "../db/prisma";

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
const releaseSignoffSchema = z
  .object({
    reviewer: z.string().trim().min(1).max(120),
    environmentLabel: z.string().trim().min(1).max(120),
    commitSha: z.string().trim().min(7).max(120),
    apiUrl: z.string().trim().url(),
    webUrl: z.string().trim().url(),
    migrationVersion: z.string().trim().min(1).max(120),
    workerHealth: z
      .object({
        status: z.enum(["green", "yellow", "red"]),
        notes: z.string().trim().max(500).nullable().optional(),
      })
      .strict(),
    cronHealth: z
      .object({
        status: z.enum(["green", "yellow", "red"]),
        notes: z.string().trim().max(500).nullable().optional(),
      })
      .strict(),
    commands: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(120),
            status: releaseCheckStatusSchema,
            output: z.string().max(10_000).nullable().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    manualChecks: z
      .object({
        reportToModeration: releaseCheckStatusSchema,
        moderationVisible: releaseCheckStatusSchema,
        privacyExport: releaseCheckStatusSchema,
        deletionPath: releaseCheckStatusSchema,
        launchModeChange: releaseCheckStatusSchema,
        trustModeTruthfulness: releaseCheckStatusSchema,
      })
      .strict(),
    recommendation: z.enum(["pilot_go", "pilot_go_with_restrictions", "no_go"]),
    summary: z.string().trim().max(4000).nullable().optional(),
    recordedAt: z.string().datetime(),
  })
  .strict();

function adminActor(req: express.Request): string {
  return ((req as any).adminUser as string | undefined) ?? "admin";
}

function requestId(req: express.Request): string | null {
  return ((req as any).requestId as string | undefined) ?? null;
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
    const region = await getRegionLaunchConfig(regionKey);
    res.json({
      item: await getPilotHealthSnapshot(region),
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

router.post(
  "/release/signoff",
  validateResource({ body: releaseSignoffSchema }),
  asyncHandler(async (req, res) => {
    const payload = releaseSignoffSchema.parse(req.body ?? {});
    await recordReleaseSignoff({
      actor: adminActor(req),
      payload: payload as ReleaseSignoffRecord,
      requestId: requestId(req),
    });
    res.json({
      ok: true,
      item: payload,
    });
  }),
);

router.post(
  "/pilot/:regionKey/controls",
  validateResource({ params: regionParamSchema, body: pilotControlsSchema }),
  asyncHandler(async (req, res) => {
    const { regionKey } = regionParamSchema.parse(req.params);
    const payload = pilotControlsSchema.parse(req.body ?? {});
    const actor = adminActor(req);
    const region = await getRegionLaunchConfig(regionKey);
    const [activeMembers, newMembersToday] = await Promise.all([
      getPilotActiveMemberCount(region.regionKey),
      getPilotNewMemberCountToday(region.regionKey),
    ]);
    const beforeLaunch = summarizePilotLaunchState(region, { activeMembers, newMembersToday });
    const preset = payload.effectiveMode ? buildLaunchControlPreset(region, payload.effectiveMode) : null;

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
