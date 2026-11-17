import express from "express";
import { exportWaitlistContacts } from "../services/emailPreferences";
import crypto from "crypto";
import rateLimit from "express-rate-limit";
import {
  Prisma,
  AdminVerifyStatus,
  AdminDisputeState,
  ConciergeActionStatus,
  ConciergeActionTargetType,
  InviteSource,
  LaunchAccessMode,
} from "../prismaClient";
import { z } from "zod";

import {
  experimentsEnabled,
  getMatchRankingExperimentKey,
  rcfaEnabled,
  rcfaExplanationsEnabled,
  rcfaMatchRankingEnabled,
} from "../config/flags";
import {
  normalizeLaunchRegionKey,
  TEXAS_LAUNCH_REGION_KEY,
  TEXAS_LAUNCH_REGION_NAME,
} from "../config/launchGate";
import { prisma } from "../db/prisma";
import { requireAdmin } from "../middleware/adminAuth";
import { downloadSelfieBytes } from "../services/selfieStorage.js";
import { listActiveStakes, updateStakeStatusById } from "../services/stakeService.js";
import { getPaypalAuthorizationStatus, voidPaypalAuthorization } from "../services/paypalClient.js";
import { emitUserVerificationUpdated } from "../services/domainEvents";
import { asyncHandler } from "../middleware/errors";
import { validateResource } from "../middleware/validateResource";
import {
  buildLaunchGateConfigForRegion,
  getRegionLaunchConfig,
  listRegionLaunchConfigs,
  sanitizePilotCities,
  sanitizeZipPrefixes,
} from "../services/launchConfig";
import { hashInviteToken } from "../services/inviteService";
import { hashDeletedIdentity } from "../services/deletedIdentity";
import { evaluatePromotionEligibility, refreshPilotKpis } from "../services/pilotKpi";
import { summarizeMatchRankingAllocation } from "../services/matchRankingRollout";
import { buildChemistryRerankEvaluation } from "../services/chemistryRerankEvaluation";
import { buildJourneyExperimentReadout } from "../services/journeyExperimentReadout";
import { applyMembershipCredit, getReferralConfig, maybeHandleAcceptedUser } from "../services/referralProgram";
import { getFirstCohortActivationGate } from "../services/releaseSignoff";
import { setExperimentAssignmentOverride } from "../services/experimentService";
import {
  recordJourneyExperimentExposure,
  recordJourneyExperimentOutcome,
} from "../services/journeyExperimentService";
import { getRecentMatchSystemKpiHistory, refreshRecentMatchSystemKpis } from "../services/matchOperatingMetrics";
import { buildMatchOpsAlerts } from "../services/matchOpsAlerts";
import { buildVerificationLevel } from "../services/verificationLevel";
import { countableDocumentStatus } from "../verify/stubPolicy";
import { buildAdminConciergeWorkspace } from "../services/adminConciergeWorkspace";
import {
  buildConciergeActionCreateData,
  buildConciergeActionUpdateData,
  serializeConciergeAction,
  GUIDED_NUDGE_ACTION_TYPE,
  type WarmIntroMemberContent,
  WARM_INTRO_ACTION_TYPE,
} from "../services/conciergeActionLog";
import { adminPhase2Router } from "./adminPhase2";

const router = express.Router();
const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false
});

const idParamSchema = z.object({ id: z.string().uuid().or(z.string().min(1)) });
const disputeUpdateSchema = z.object({
  state: z.string().optional(),
  resolutionSummary: z.string().optional(),
  slaDue: z.string().optional(),
  notes: z.string().optional()
});
const notesSchema = z.object({ notes: z.string().optional() });
const reasonSchema = z.object({ reason: z.string().optional() });
const emailSchema = z.object({ email: z.string().email() });
const userPlanOverrideSchema = z
  .object({
    tier: z.enum(["FREE", "MEMBER", "FOUNDING"]),
    complimentaryMonths: z.number().int().min(0).max(24).optional(),
    notes: z.string().trim().max(240).optional().nullable(),
  })
  .strict();
const regionParamSchema = z.object({ regionKey: z.string().min(1) });
const launchModeSchema = z.object({
  mode: z.enum(["WAITLIST_ONLY", "INVITE_ONLY", "PUBLIC"]),
  autoPromoteEnabled: z.boolean().optional(),
  promoteCriteria: z
    .object({
      verifiedWauThreshold: z.number().int().positive().optional(),
      maxReportsPer100Wau: z.number().int().positive().optional(),
      minConsecutiveDays: z.number().int().positive().optional(),
    })
    .optional(),
});
const regionConfigSchema = z.object({
  regionKey: z
    .string()
    .trim()
    .min(2)
    .max(48)
    .regex(/^[a-z0-9-]+$/i),
  name: z.string().trim().min(2).max(120),
  centerLat: z.number().finite().min(-90).max(90),
  centerLng: z.number().finite().min(-180).max(180),
  radiusMiles: z.number().finite().positive().max(1000),
  mode: z.enum(["WAITLIST_ONLY", "INVITE_ONLY", "PUBLIC"]).optional(),
  autoPromoteEnabled: z.boolean().optional(),
  promoteCriteria: z
    .object({
      verifiedWauThreshold: z.number().int().positive().optional(),
      maxReportsPer100Wau: z.number().int().positive().optional(),
      minConsecutiveDays: z.number().int().positive().optional(),
    })
    .optional(),
  pilotCities: z.array(z.string().trim().min(1).max(100)).max(250).optional(),
  zipPrefixes: z.array(z.string().trim().min(1).max(10)).max(250).optional(),
});
const inviteCampaignSchema = z.object({
  name: z.string().min(2),
  source: z.nativeEnum(InviteSource),
  maxUses: z.number().int().positive().optional().nullable(),
  expiresAt: z.string().datetime().optional().nullable(),
  inviteMaxUses: z.number().int().positive().optional().nullable(),
});
const inviteSchema = z.object({
  maxUses: z.number().int().positive().optional().nullable(),
  expiresAt: z.string().datetime().optional().nullable(),
  intendedEmail: z.string().email().optional().nullable(),
  intendedPhone: z.string().optional().nullable(),
  campaignId: z.string().uuid().optional().nullable(),
});
const referralConfigSchema = z.object({
  foundingMonths: z.number().int().min(0).optional(),
  referralMonths: z.number().int().min(0).optional(),
  annualReferralCap: z.number().int().min(0).optional(),
  minActiveDays: z.number().int().min(0).optional(),
  minMessages: z.number().int().min(0).optional(),
});
const experimentKeySchema = z.object({ key: z.string().min(1) });
const experimentOverrideSchema = z.object({
  userId: z.string().uuid().or(z.string().min(1)),
  variant: z.string().min(1),
});
const conciergeWorkspaceQuerySchema = z.object({
  memberId: z.string().uuid().optional(),
  matchId: z.string().uuid().optional(),
});
const waitlistContactListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});
const conciergeActionTypeValues = [
  "member_follow_up",
  "match_plan_support",
  "post_date_follow_up",
  "stake_support",
  "safety_review",
  "internal_note",
  WARM_INTRO_ACTION_TYPE,
  GUIDED_NUDGE_ACTION_TYPE,
] as const;
const conciergeActionTypeSchema = z.enum(conciergeActionTypeValues);
const warmIntroWorkflowStatusSchema = z.enum(["draft", "ready", "superseded", "archived"]);
const guidedNudgeWorkflowStatusSchema = z.enum([
  "drafted",
  "copied",
  "sent_via_existing_channel",
  "dismissed",
]);
const conciergePromptFamilySchema = z.enum([
  "warm_intro",
  "opening_move_assist",
  "proposal_bridge",
  "light_plan_ask",
  "specific_plan_proposal",
  "day_of_reassurance",
  "running_late_recovery",
  "day_of_help",
  "no_show_support",
  "bridge_to_reconfirm",
  "different_time_suggestion",
  "more_chat_before_plan",
  "concierge_help_offer",
  "reply_assist",
  "momentum_nudge",
  "reengagement_assist",
  "plan_confirmation_nudge",
  "reflection_follow_up",
  "outcome_resolution_check_in",
  "outcome_recovery_support",
  "second_date_follow_up",
  "second_date_bridge",
  "second_date_gentle_opener",
  "second_date_specific_proposal",
  "keep_light_bridge",
  "soft_hold_follow_up",
  "graceful_close_note",
  "graceful_close_message",
  "graceful_close_support",
  "next_step_concierge_follow_up",
  "safety_support_check_in",
  "safety_follow_up_support",
]);
const operatorDraftPostureSchema = z.enum([
  "direct_reversible",
  "clarify_or_hold",
  "fresh_intent_check",
  "support_first",
  "soft_scaffold",
]);
const operatorDraftOverrideReasonSchema = z.enum([
  "member_signal_changed",
  "safety_context",
  "too_early",
  "too_pushy",
  "needed_softer_tone",
  "needed_more_direct_tone",
  "other",
]);
const draftProvenanceSchema = z
  .object({
    suggestedPromptFamily: conciergePromptFamilySchema.nullable().optional(),
    suggestedDraftPosture: operatorDraftPostureSchema.nullable().optional(),
    chosenPromptFamily: conciergePromptFamilySchema.nullable().optional(),
    followedSuggestedFamily: z.boolean().nullable().optional(),
    overrideReason: operatorDraftOverrideReasonSchema.nullable().optional(),
  })
  .strict()
  .refine(
    (payload) => Boolean(payload.suggestedPromptFamily || payload.suggestedDraftPosture || payload.chosenPromptFamily),
    { message: "Draft provenance requires a suggested or chosen draft family." },
  );
const warmIntroAudienceSchema = z.enum(["member_a", "member_b", "both"]);
const warmIntroMemberContentSchema = z
  .object({
    headline: z.string().trim().min(3).max(180),
    whyThisCouldWork: z.array(z.string().trim().min(3).max(180)).min(1).max(3),
    conversationStarter: z.string().trim().min(3).max(280),
    goodNextStep: z.string().trim().min(3).max(280),
    safetyNote: z
      .string()
      .trim()
      .max(240)
      .transform((value) => (value.length ? value : null))
      .nullable()
      .optional(),
  })
  .strict();
const conciergeAssignedToSchema = z
  .string()
  .trim()
  .max(120)
  .transform((value) => (value.length ? value : null))
  .nullable()
  .optional();
const conciergeReasonTagsSchema = z.array(z.string().trim().min(1).max(40)).max(8).optional();
const conciergeActionCreateSchema = z
  .object({
    targetType: z.nativeEnum(ConciergeActionTargetType),
    targetId: z.string().uuid(),
    actionType: conciergeActionTypeSchema,
    status: z.nativeEnum(ConciergeActionStatus).default(ConciergeActionStatus.needs_action),
    workflowStatus: z.string().trim().min(1).max(64).optional(),
    audience: warmIntroAudienceSchema.optional(),
    summary: z.string().trim().min(3).max(180),
    body: z
      .string()
      .trim()
      .max(4000)
      .transform((value) => (value.length ? value : null))
      .nullable()
      .optional(),
    reasonTags: conciergeReasonTagsSchema,
    draftProvenance: draftProvenanceSchema.optional(),
    draftText: z
      .string()
      .trim()
      .max(4000)
      .transform((value) => (value.length ? value : null))
      .nullable()
      .optional(),
    memberContent: warmIntroMemberContentSchema.optional(),
    assignedTo: conciergeAssignedToSchema,
  })
  .strict()
  .superRefine((payload, ctx) => {
    if (payload.actionType === WARM_INTRO_ACTION_TYPE) {
      if (!payload.audience) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["audience"],
          message: "Warm intro packets require an audience.",
        });
      }
      if (!payload.memberContent) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["memberContent"],
          message: "Warm intro packets require member-visible content.",
        });
      }
      if (
        payload.workflowStatus !== undefined &&
        !warmIntroWorkflowStatusSchema.safeParse(payload.workflowStatus).success
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["workflowStatus"],
          message: "Warm intro packet status must be draft, ready, superseded, or archived.",
        });
      }
      return;
    }

    if (payload.actionType === GUIDED_NUDGE_ACTION_TYPE) {
      if (payload.audience !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["audience"],
          message: "Guided nudges do not use audience targeting.",
        });
      }
      if (payload.memberContent !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["memberContent"],
          message: "Guided nudges do not use warm intro member content.",
        });
      }
      if (
        payload.workflowStatus !== undefined &&
        !guidedNudgeWorkflowStatusSchema.safeParse(payload.workflowStatus).success
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["workflowStatus"],
          message:
            "Guided nudge status must be drafted, copied, sent_via_existing_channel, or dismissed.",
        });
      }
      return;
    }

    if (payload.workflowStatus !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["workflowStatus"],
        message: "Workflow status is only supported for warm intro packets and guided nudges.",
      });
    }
    if (payload.audience !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["audience"],
        message: "Audience targeting is only supported for warm intro packets.",
      });
    }
    if (payload.memberContent !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["memberContent"],
        message: "Member-visible packet content is only supported for warm intro packets.",
      });
    }
  });
const conciergeActionPatchSchema = z
  .object({
    actionType: conciergeActionTypeSchema.optional(),
    status: z.nativeEnum(ConciergeActionStatus).optional(),
    workflowStatus: z.string().trim().min(1).max(64).optional(),
    audience: warmIntroAudienceSchema.optional(),
    summary: z.string().trim().min(3).max(180).optional(),
    body: z
      .string()
      .trim()
      .max(4000)
      .transform((value) => (value.length ? value : null))
      .nullable()
      .optional(),
    reasonTags: conciergeReasonTagsSchema,
    draftProvenance: draftProvenanceSchema.optional(),
    draftText: z
      .string()
      .trim()
      .max(4000)
      .transform((value) => (value.length ? value : null))
      .nullable()
      .optional(),
    memberContent: warmIntroMemberContentSchema.optional(),
    assignedTo: conciergeAssignedToSchema,
  })
  .strict()
  .superRefine((payload, ctx) => {
    if (payload.actionType === WARM_INTRO_ACTION_TYPE) {
      if (
        payload.workflowStatus !== undefined &&
        !warmIntroWorkflowStatusSchema.safeParse(payload.workflowStatus).success
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["workflowStatus"],
          message: "Warm intro packet status must be draft, ready, superseded, or archived.",
        });
      }
      return;
    }

    if (payload.actionType === GUIDED_NUDGE_ACTION_TYPE) {
      if (payload.audience !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["audience"],
          message: "Guided nudges do not use audience targeting.",
        });
      }
      if (payload.memberContent !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["memberContent"],
          message: "Guided nudges do not use warm intro member content.",
        });
      }
      if (
        payload.workflowStatus !== undefined &&
        !guidedNudgeWorkflowStatusSchema.safeParse(payload.workflowStatus).success
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["workflowStatus"],
          message:
            "Guided nudge status must be drafted, copied, sent_via_existing_channel, or dismissed.",
        });
      }
      return;
    }

  })
  .refine((payload) => Object.values(payload).some((value) => value !== undefined), {
    message: "At least one field must be updated.",
  });

function normalizeWarmIntroMemberContent(
  value:
    | z.infer<typeof warmIntroMemberContentSchema>
    | undefined,
): WarmIntroMemberContent | undefined {
  if (!value) {
    return undefined;
  }
  return {
    headline: value.headline,
    whyThisCouldWork: value.whyThisCouldWork,
    conversationStarter: value.conversationStarter,
    goodNextStep: value.goodNextStep,
    safetyNote: value.safetyNote ?? null,
  };
}

function resolveCreateWorkflowStatus(actionType: string, workflowStatus: string | undefined): string | null {
  if (actionType === WARM_INTRO_ACTION_TYPE) {
    return workflowStatus ?? "draft";
  }
  if (actionType === GUIDED_NUDGE_ACTION_TYPE) {
    return workflowStatus ?? "drafted";
  }
  return workflowStatus ?? null;
}

function getConciergeActionPatchIssues(
  actionType: string,
  payload: z.infer<typeof conciergeActionPatchSchema>,
): Array<{ path: string; message: string }> {
  const issues: Array<{ path: string; message: string }> = [];

  if (actionType === WARM_INTRO_ACTION_TYPE) {
    if (
      payload.workflowStatus !== undefined &&
      !warmIntroWorkflowStatusSchema.safeParse(payload.workflowStatus).success
    ) {
      issues.push({
        path: "workflowStatus",
        message: "Warm intro packet status must be draft, ready, superseded, or archived.",
      });
    }
    return issues;
  }

  if (actionType === GUIDED_NUDGE_ACTION_TYPE) {
    if (payload.audience !== undefined) {
      issues.push({
        path: "audience",
        message: "Guided nudges do not use audience targeting.",
      });
    }
    if (payload.memberContent !== undefined) {
      issues.push({
        path: "memberContent",
        message: "Guided nudges do not use warm intro member content.",
      });
    }
    if (
      payload.workflowStatus !== undefined &&
      !guidedNudgeWorkflowStatusSchema.safeParse(payload.workflowStatus).success
    ) {
      issues.push({
        path: "workflowStatus",
        message:
          "Guided nudge status must be drafted, copied, sent_via_existing_channel, or dismissed.",
      });
    }
    return issues;
  }

  if (payload.workflowStatus !== undefined) {
    issues.push({
      path: "workflowStatus",
      message: "Workflow status is only supported for warm intro packets and guided nudges.",
    });
  }
  if (payload.audience !== undefined) {
    issues.push({
      path: "audience",
      message: "Audience targeting is only supported for warm intro packets.",
    });
  }
  if (payload.memberContent !== undefined) {
    issues.push({
      path: "memberContent",
      message: "Member-visible packet content is only supported for warm intro packets.",
    });
  }

  return issues;
}

function shouldSupersedeWarmIntroPacket(params: {
  actionType: string;
  targetType: ConciergeActionTargetType;
  workflowStatus: string | null;
}): boolean {
  return (
    params.actionType === WARM_INTRO_ACTION_TYPE &&
    params.targetType === ConciergeActionTargetType.match &&
    params.workflowStatus === "ready"
  );
}

async function supersedeOtherWarmIntroPackets(params: {
  tx: Prisma.TransactionClient;
  targetId: string;
  exceptId: string;
  actor: string;
}) {
  const existing = await params.tx.conciergeAction.findMany({
    where: {
      targetType: ConciergeActionTargetType.match,
      targetId: params.targetId,
      actionType: WARM_INTRO_ACTION_TYPE,
      workflowStatus: "ready",
      id: { not: params.exceptId },
    },
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
  });

  const changes: Array<{
    before: Prisma.ConciergeActionGetPayload<object>;
    after: Prisma.ConciergeActionGetPayload<object>;
  }> = [];

  for (const action of existing) {
    const updated = await params.tx.conciergeAction.update({
      where: { id: action.id },
      data: {
        workflowStatus: "superseded",
        status: ConciergeActionStatus.resolved,
        updatedBy: params.actor,
        resolvedAt: action.resolvedAt ?? new Date(),
        closedAt: null,
      },
    });
    changes.push({ before: action, after: updated });
  }

  return changes;
}

const toInt = (value: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const toBool = (value: string | undefined, fallback = false): boolean => {
  if (typeof value !== "string") {
    return fallback;
  }
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }
  return fallback;
};

const getMaxPilotInviteBatch = (): number => {
  return toInt(process.env.PILOT_INVITE_BATCH_MAX, 25);
};

const normalizeEmail = (value?: string | null) => {
  if (!value) return null;
  return value.trim().toLowerCase();
};

const parseOptionalDate = (value?: string | null) => {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const serializeMatchSystemKpi = (
  snapshot: Awaited<ReturnType<typeof getRecentMatchSystemKpiHistory>>[number],
) => ({
  date: snapshot.date.toISOString(),
  computedAt: snapshot.computedAt.toISOString(),
  windowDays: snapshot.windowDays,
  verifiedActiveUsers: snapshot.verifiedActiveUsers,
  chatsOpened: snapshot.chatsOpened,
  matchesWithFirstMessage: snapshot.matchesWithFirstMessage,
  dateStakeAuthorizations: snapshot.dateStakeAuthorizations,
  successfulDates: snapshot.successfulDates,
  noShowOrFailedDates: snapshot.noShowOrFailedDates,
  positiveFeedbackCount: snapshot.positiveFeedbackCount,
  hardNoFeedbackCount: snapshot.hardNoFeedbackCount,
  successfulDatesPer100VerifiedActiveUsers: snapshot.successfulDatesPer100VerifiedActiveUsers,
});

const normalizeRegionKey = (value: string): string => {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return normalized ? normalizeLaunchRegionKey(normalized) : "";
};

const isTexasLaunchRegion = (regionKey?: string | null): boolean =>
  normalizeLaunchRegionKey(regionKey) === TEXAS_LAUNCH_REGION_KEY;

const texasAdminControlsLockedResponse = (regionKey: string) => ({
  error: "TEXAS_PUBLIC_BETA_CONTROLS_LOCKED",
  regionKey: TEXAS_LAUNCH_REGION_KEY,
  requestedRegionKey: regionKey,
  message: "Texas is a statewide public beta; launch controls are always enabled, unpaused, and uncapped.",
});

const normalizeTexasAdminRegion = <T extends {
  regionKey: string;
  name: string;
  mode: LaunchAccessMode;
  regionEnabled: boolean;
  admitsPaused: boolean;
  invitesPaused: boolean;
  newMemberDailyCap: number | null;
  activeMemberCap: number | null;
  fallbackMessage: string | null;
}>(region: T): T => {
  if (!isTexasLaunchRegion(region.regionKey)) {
    return region;
  }

  return {
    ...region,
    regionKey: TEXAS_LAUNCH_REGION_KEY,
    name: TEXAS_LAUNCH_REGION_NAME,
    mode: "PUBLIC" as LaunchAccessMode,
    regionEnabled: true,
    admitsPaused: false,
    invitesPaused: false,
    newMemberDailyCap: null,
    activeMemberCap: null,
    fallbackMessage: null,
  };
};

const resolveAppUrl = (): string => {
  const fallback = "https://intake.verami.app";
  const base = (
    process.env.INTAKE_APP_URL ||
    process.env.PUBLIC_BASE_URL ||
    process.env.FRONTEND_URL ||
    process.env.APP_URL ||
    fallback
  ).trim();
  const normalized = base.replace(/\/+$/, "");
  if (/^https?:\/\/api\./i.test(normalized)) {
    return fallback;
  }
  if (/^https?:\/\/(www\.)?verami\.app/i.test(normalized) && !normalized.includes("intake")) {
    return fallback;
  }
  return normalized;
};

const generateInviteToken = (): string => {
  return crypto.randomBytes(16).toString("base64url");
};

const buildInviteUrl = (token: string): string => {
  return `${resolveAppUrl()}/launch-gate?src=invite&invite=${encodeURIComponent(token)}`;
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const hasDelegateMethod = (delegate: unknown, method: string): boolean => {
  return Boolean(delegate && typeof (delegate as Record<string, unknown>)[method] === "function");
};

const isMissingTableError = (error: unknown, tableName?: string): boolean => {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }
  if (error.code !== "P2021") {
    return false;
  }
  if (!tableName) {
    return true;
  }
  const table = String(error.meta?.table ?? "").toLowerCase();
  const expected = tableName.toLowerCase();
  return table === expected || table.endsWith(`.${expected}`) || table.endsWith(expected);
};

const isMissingColumnError = (error: unknown, columnName?: string): boolean => {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }
  if (error.code !== "P2022") {
    return false;
  }
  if (!columnName) {
    return true;
  }
  const column = String(error.meta?.column ?? "").toLowerCase();
  const expected = columnName.toLowerCase();
  return column === expected || column.endsWith(`.${expected}`) || column.endsWith(expected);
};

const isForeignKeyConstraintError = (error: unknown): boolean => {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003";
};

const SELFIE_PENDING_STATUSES = ["pending", "needs_manual_review", "PENDING", "NEEDS_MANUAL_REVIEW"] as const;
const SELFIE_REVIEWED_STATUSES = ["approved", "rejected", "APPROVED", "REJECTED"] as const;

const SELFIE_VERIFICATION_TRANSITION_SELECT = {
  phoneVerified: true,
  selfieStatus: true,
} satisfies Prisma.UserSelect;

const buildSelfieVerificationAuditSnapshot = (user: { selfieStatus: string }) => ({
  selfieStatus: user.selfieStatus,
});

const ADMIN_MUTATION_USER_SELECT = {
  id: true,
  email: true,
  verified: true,
  verifiedAt: true,
  phone: true,
  phoneNumber: true,
  phoneVerified: true,
  phoneVerifiedAt: true,
  selfieStatus: true,
  selfieUploadedAt: true,
  selfieReviewReason: true,
  selfieLastCheckedAt: true,
  planStatus: true,
  membershipActiveUntil: true,
  membershipStatus: true,
  membershipSource: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

const contentTypeFromSelfieKey = (value: string): string => {
  const lower = value.toLowerCase();
  if (lower.endsWith(".png")) {
    return "image/png";
  }
  return "image/jpeg";
};

const deriveSelfieKeyCandidates = (value: string | null | undefined): string[] => {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) {
    return [];
  }

  const keySet = new Set<string>();
  const pushCandidate = (input: string | null | undefined) => {
    const candidate = typeof input === "string" ? input.trim() : "";
    if (!candidate) {
      return;
    }
    const decoded = (() => {
      try {
        return decodeURIComponent(candidate);
      } catch {
        return candidate;
      }
    })();
    const normalized = decoded.replace(/^\/+/, "");
    const idx = normalized.toLowerCase().indexOf("selfies/");
    if (idx >= 0) {
      keySet.add(normalized.slice(idx));
    }
  };

  pushCandidate(raw);

  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      pushCandidate(url.pathname);
      pushCandidate(url.searchParams.get("key"));
      pushCandidate(url.searchParams.get("selfie"));
      pushCandidate(url.searchParams.get("selfieKey"));
    } catch {
      // ignore parse failures and rely on direct candidate parsing
    }
  }

  return Array.from(keySet);
};

const deriveDirectSelfieUrl = (value: string | null | undefined): string | null => {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return null;
  if (!/^https?:\/\//i.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    return parsed.toString();
  } catch {
    return null;
  }
};

const isSelfieBlobMissingError = (error: unknown): boolean => {
  if (!error || typeof error !== "object") {
    return false;
  }
  const record = error as {
    code?: unknown;
    message?: unknown;
    $metadata?: { httpStatusCode?: unknown };
  };
  const code = typeof record.code === "string" ? record.code.trim().toUpperCase() : "";
  if (code === "ENOENT" || code === "NOSUCHKEY" || code === "NOTFOUND" || code === "NO_SUCH_KEY") {
    return true;
  }
  const httpStatusCode =
    typeof record.$metadata?.httpStatusCode === "number" ? record.$metadata.httpStatusCode : null;
  if (httpStatusCode === 404) {
    return true;
  }
  const message = typeof record.message === "string" ? record.message.trim().toLowerCase() : "";
  return (
    message.includes("enoent") ||
    message.includes("no such key") ||
    message.includes("not found") ||
    message.includes("invalid_selfie_key")
  );
};

async function safeDeleteMany(label: string, op: () => Promise<unknown>): Promise<void> {
  try {
    await op();
  } catch (error) {
    if (!isMissingTableError(error)) {
      throw error;
    }
    const table = error instanceof Prisma.PrismaClientKnownRequestError ? String(error.meta?.table ?? "") : "";
    console.warn(`[admin] ${label} cleanup skipped due to missing table`, { table });
  }
}

async function deleteUserAssociations(client: any, userId: string, normalizedEmail: string | null) {
  await safeDeleteMany("intakeDraft", () => client.intakeDraft.deleteMany({ where: { userId } }));
  await safeDeleteMany("matchMessage", () => client.matchMessage.deleteMany({ where: { senderId: userId } }));
  await safeDeleteMany("report", () =>
    client.report.deleteMany({ where: { OR: [{ reporter: userId }, { reported: userId }] } }),
  );
  await safeDeleteMany("feedback", () => client.feedback.deleteMany({ where: { fromUser: userId } }));
  await safeDeleteMany("dateStake", () =>
    client.dateStake.deleteMany({ where: { OR: [{ initiatorId: userId }, { counterpartId: userId }] } }),
  );
  await safeDeleteMany("stake", () => client.stake.deleteMany({ where: { userId } }));
  await safeDeleteMany("stakeIntent", () => client.stakeIntent.deleteMany({ where: { userId } }));
  await safeDeleteMany("match", () => client.match.deleteMany({ where: { OR: [{ a: userId }, { b: userId }] } }));
  await safeDeleteMany("paypalSubscription", () => client.paypalSubscription.deleteMany({ where: { userId } }));
  await safeDeleteMany("agentFeedback", () => client.agentFeedback.deleteMany({ where: { memberId: userId } }));
  await safeDeleteMany("agentSuggestion", () => client.agentSuggestion.deleteMany({ where: { memberId: userId } }));
  await safeDeleteMany("riskDecision", () => client.riskDecision.deleteMany({ where: { memberId: userId } }));
  await safeDeleteMany("selfieVerificationSession", () =>
    client.selfieVerificationSession.deleteMany({ where: { userId } }),
  );
  await safeDeleteMany("faceCheckAttempt", () => client.faceCheckAttempt.deleteMany({ where: { userId } }));
  await safeDeleteMany("chemistryPhoto", () => client.chemistryPhoto.deleteMany({ where: { userId } }));
  await safeDeleteMany("chemistryScanSession", () => client.chemistryScanSession.deleteMany({ where: { userId } }));
  await safeDeleteMany("verificationStatus", () => client.verificationStatus.deleteMany({ where: { userId } }));
  await safeDeleteMany("phoneVerification", () => client.phoneVerification.deleteMany({ where: { userId } }));
  await safeDeleteMany("profileEmbedding", () => client.profileEmbedding.deleteMany({ where: { userId } }));
  await safeDeleteMany("preferences", () => client.preferences.deleteMany({ where: { userId } }));
  await safeDeleteMany("valuesMap", () => client.valuesMap.deleteMany({ where: { userId } }));
  await safeDeleteMany("profile", () => client.profile.deleteMany({ where: { userId } }));
  await safeDeleteMany("adminVerification", () => client.adminVerification.deleteMany({ where: { userId } }));
  await safeDeleteMany("adminDispute", () =>
    client.adminDispute.deleteMany({ where: { OR: [{ userId }, { counterpartyId: userId }] } }),
  );
  await safeDeleteMany("creditLedger", () => client.creditLedger.deleteMany({ where: { userId } }));
  await safeDeleteMany("referral", () =>
    client.referral.deleteMany({ where: { OR: [{ referrerUserId: userId }, { referredUserId: userId }] } }),
  );
  await safeDeleteMany("userActivityDay", () => client.userActivityDay.deleteMany({ where: { userId } }));
  await safeDeleteMany("invite", () => client.invite.deleteMany({ where: { referrerUserId: userId } }));
  await safeDeleteMany("credentialClaim", () => client.credentialClaim.deleteMany({ where: { userId } }));
  await safeDeleteMany("rcfaCompatibilityCache", () =>
    client.rcfaCompatibilityCache.deleteMany({ where: { OR: [{ userAId: userId }, { userBId: userId }] } }),
  );
  await safeDeleteMany("rcfaAssessmentResponse", () =>
    client.rcfaAssessmentResponse.deleteMany({ where: { session: { userId } } }),
  );
  await safeDeleteMany("rcfaAssessmentResult", () => client.rcfaAssessmentResult.deleteMany({ where: { userId } }));
  await safeDeleteMany("rcfaAssessmentSession", () => client.rcfaAssessmentSession.deleteMany({ where: { userId } }));

  if (normalizedEmail) {
    await safeDeleteMany("matchFeedback", () => client.matchFeedback.deleteMany({ where: { email: normalizedEmail } }));
    await safeDeleteMany("otpToken", () => client.otpToken.deleteMany({ where: { email: normalizedEmail } }));
    await safeDeleteMany("conciergeSnapshot", () =>
      client.conciergeSnapshot.deleteMany({ where: { email: normalizedEmail } }),
    );
  }
}

async function writeAudit(params: {
  actor: string;
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  notes?: string | null;
  requestId?: string | undefined;
  payloadSummary?: Record<string, unknown> | undefined;
}) {
  const { actor, action, entityType, entityId, before, after, notes, requestId, payloadSummary } = params;
  const summary = payloadSummary ? JSON.stringify(payloadSummary) : null;
  const combinedNotes = [notes, summary, requestId ? `requestId=${requestId}` : null]
    .filter(Boolean)
    .join(" | ");
  try {
    await prisma.adminAudit.create({
      data: {
        actor,
        action,
        entityType,
        entityId,
        before: before ? (before as Prisma.InputJsonValue) : undefined,
        after: after ? (after as Prisma.InputJsonValue) : undefined,
        notes: combinedNotes || undefined,
      },
    });
  } catch (error) {
    if (isMissingTableError(error, "admin_audit") || isMissingColumnError(error)) {
      const table =
        error instanceof Prisma.PrismaClientKnownRequestError ? String(error.meta?.table ?? "") : "";
      const column =
        error instanceof Prisma.PrismaClientKnownRequestError ? String(error.meta?.column ?? "") : "";
      console.warn("[admin] audit write skipped due to schema mismatch", { table, column, action, entityType });
      return;
    }
    throw error;
  }
}

async function purgeUserAssociations(params: { userId: string; email?: string | null }) {
  const { userId } = params;
  const normalizedEmail = normalizeEmail(params.email);

  await deleteUserAssociations(prisma, userId, normalizedEmail);
}

async function deleteUserWithIdentityTombstone(user: { id: string; email: string }): Promise<void> {
  const completedAt = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.user.delete({ where: { id: user.id }, select: { id: true } });
    await tx.accountDeletionRequest.create({
      data: {
        userId: user.id,
        status: "completed",
        reason: "admin_delete",
        requestedAt: completedAt,
        executableAt: completedAt,
        startedAt: completedAt,
        completedAt,
        force: true,
        metadata: {
          deletedIdentityHash: hashDeletedIdentity(user.email),
          source: "admin_delete",
        },
      },
    });
  });
}

async function resetUserData(params: { userId: string; email?: string | null }) {
  const { userId } = params;
  const normalizedEmail = normalizeEmail(params.email);

  await prisma.$transaction(async (tx) => {
    await deleteUserAssociations(tx, userId, normalizedEmail);

    await tx.user.update({
      where: { id: userId },
      data: {
        verified: false,
        verifiedAt: null,
        verificationEmailSentAt: null,
        phone: null,
        phoneNumber: null,
        phoneVerified: false,
        phoneVerifiedAt: null,
        phoneCarrierType: null,
        phoneCarrierName: null,
        selfieStatus: "none",
        selfieUrl: null,
        selfieUploadedAt: null,
        selfieReviewReason: null,
        selfieLastCheckedAt: null,
        faceCheckStatus: "not_started",
        faceCheckPassedAt: null,
        faceCheckModeOverride: null,
        faceEmbeddingJson: Prisma.DbNull,
        faceEmbeddingVersion: null,
        faceCheckLastReason: null,
        faceDuplicateRiskScore: null,
        chemistryStatus: "off",
        chemistryTags: [],
        chemistryUpdatedAt: null,
        chemistryEmbeddingJson: Prisma.DbNull,
        chemistryConsentAt: null,
        chemistryConsentJson: Prisma.DbNull,
        chemistryInsightsJson: Prisma.DbNull,
        isVerifiedToday: false,
        verificationRefreshedAt: null,
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        stripeDefaultPaymentMethodId: null,
        paypalSubscriptionId: null,
        paypalPayerId: null,
        planStatus: "inactive",
        membershipStatus: "INACTIVE",
        membershipActiveUntil: null,
        membershipSource: null,
        inviteId: null,
        inviteConsumedAt: null,
        launchMode: null,
        launchCheckedAt: null,
        launchRiskFlags: Prisma.DbNull,
        lastActivityIp: null,
        lastActivityUserAgent: null,
        intakeComplete: false,
        passwordHash: null,
      },
    });
  });

}

router.use(adminLimiter as unknown as express.RequestHandler);
router.use(requireAdmin);
router.use(express.json());
router.use(adminPhase2Router);

// Verifications ----------------------------------------------------------------
router.get("/verifications", asyncHandler(async (req, res) => {
  const limit = toInt(req.query.limit as string | undefined, 50);
  const status = (req.query.status as string | undefined)?.trim();

  const where: Prisma.AdminVerificationWhereInput = {};
  if (status) {
    where.status = status as AdminVerifyStatus;
  }

  let records: Array<unknown> = [];
  try {
    records = await prisma.adminVerification.findMany({
      where,
      orderBy: { submittedAt: "desc" },
      take: limit,
      include: { user: true },
    });
  } catch (error) {
    if (!isMissingTableError(error, "admin_verifications")) {
      throw error;
    }
    console.warn("[admin] admin_verifications table missing; returning empty verifications list");
  }

  res.json({ items: records });
}));

router.post("/verifications/:id/approve", validateResource({ params: idParamSchema, body: notesSchema.optional() }), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const actor = (req as any).adminUser as string;
  const notes = (req.body?.notes as string | undefined)?.trim();

  const current = await prisma.adminVerification.findUnique({ where: { id } });
  if (!current) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.adminVerification.update({
    where: { id },
    data: { status: "approved", lastActionBy: actor, notes: notes ?? current.notes },
  });

  await writeAudit({
    actor,
    action: "verification.approve",
    entityType: "admin_verification",
    entityId: id,
    before: current,
    after: updated,
    notes,
    requestId: (req as any).requestId,
    payloadSummary: { id, notes }
  });

  res.json({ ok: true, item: updated });
}));

router.post("/verifications/:id/deny", validateResource({ params: idParamSchema, body: notesSchema.optional() }), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const actor = (req as any).adminUser as string;
  const notes = (req.body?.notes as string | undefined)?.trim();

  const current = await prisma.adminVerification.findUnique({ where: { id } });
  if (!current) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.adminVerification.update({
    where: { id },
    data: { status: "denied", lastActionBy: actor, notes: notes ?? current.notes },
  });

  await writeAudit({
    actor,
    action: "verification.deny",
    entityType: "admin_verification",
    entityId: id,
    before: current,
    after: updated,
    notes,
    requestId: (req as any).requestId,
    payloadSummary: { id, notes }
  });

  res.json({ ok: true, item: updated });
}));

// Disputes ---------------------------------------------------------------------
router.get("/disputes", asyncHandler(async (req, res) => {
  const limit = toInt(req.query.limit as string | undefined, 50);
  const state = (req.query.state as string | undefined)?.trim();

  const where: Prisma.AdminDisputeWhereInput = {};
  if (state) {
    where.state = state as AdminDisputeState;
  }

  let items: Array<unknown> = [];
  try {
    items = await prisma.adminDispute.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  } catch (error) {
    if (!isMissingTableError(error, "admin_disputes")) {
      throw error;
    }
    console.warn("[admin] admin_disputes table missing; returning empty disputes list");
  }

  res.json({ items });
}));

router.post("/disputes/:id/update", validateResource({ params: idParamSchema, body: disputeUpdateSchema }), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const actor = (req as any).adminUser as string;
  const { state, resolutionSummary, slaDue } = req.body ?? {};
  const notes = (req.body?.notes as string | undefined)?.trim();

  const current = await prisma.adminDispute.findUnique({ where: { id } });
  if (!current) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.adminDispute.update({
    where: { id },
    data: {
      state: state as AdminDisputeState ?? current.state,
      resolutionSummary: resolutionSummary ?? current.resolutionSummary,
      slaDue: slaDue ? new Date(slaDue) : current.slaDue,
    },
  });

  await writeAudit({
    actor,
    action: "dispute.update",
    entityType: "admin_dispute",
    entityId: id,
    before: current,
    after: updated,
    notes,
    requestId: (req as any).requestId,
    payloadSummary: { state, resolutionSummary, slaDue }
  });

  res.json({ ok: true, item: updated });
}));

// AI Flags ---------------------------------------------------------------------
router.get("/ai-flags", asyncHandler(async (req, res) => {
  const limit = toInt(req.query.limit as string | undefined, 50);
  const status = (req.query.status as string | undefined)?.trim();

  const where: Prisma.AdminAiFlagWhereInput = {};
  if (status) {
    where.status = status;
  }

  let items: Array<unknown> = [];
  try {
    items = await prisma.adminAiFlag.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  } catch (error) {
    if (!isMissingTableError(error, "admin_ai_flags")) {
      throw error;
    }
    console.warn("[admin] admin_ai_flags table missing; returning empty ai flags list");
  }

  res.json({ items });
}));

router.post("/ai-flags/:id/dismiss", validateResource({ params: idParamSchema, body: notesSchema.optional() }), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const actor = (req as any).adminUser as string;
  const notes = (req.body?.notes as string | undefined)?.trim();

  const current = await prisma.adminAiFlag.findUnique({ where: { id } });
  if (!current) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.adminAiFlag.update({
    where: { id },
    data: { status: "dismissed", requiresHuman: false },
  });

  await writeAudit({
    actor,
    action: "ai_flag.dismiss",
    entityType: "admin_ai_flag",
    entityId: id,
    before: current,
    after: updated,
    notes,
    requestId: (req as any).requestId,
    payloadSummary: { id, status: "dismissed" }
  });

  res.json({ ok: true, item: updated });
}));

router.post("/ai-flags/:id/escalate", validateResource({ params: idParamSchema, body: notesSchema.optional() }), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const actor = (req as any).adminUser as string;
  const notes = (req.body?.notes as string | undefined)?.trim();

  const current = await prisma.adminAiFlag.findUnique({ where: { id } });
  if (!current) {
    return res.status(404).json({ error: "not_found" });
  }

  const updated = await prisma.adminAiFlag.update({
    where: { id },
    data: { status: "escalated", requiresHuman: true },
  });

  await writeAudit({
    actor,
    action: "ai_flag.escalate",
    entityType: "admin_ai_flag",
    entityId: id,
    before: current,
    after: updated,
    notes,
    requestId: (req as any).requestId,
    payloadSummary: { id, status: "escalated" }
  });

  res.json({ ok: true, item: updated });
}));

// Experiments ------------------------------------------------------------------
router.post(
  "/experiments/:key/override",
  validateResource({ params: experimentKeySchema, body: experimentOverrideSchema }),
  asyncHandler(async (req, res) => {
    const key = req.params.key;
    const actor = (req as any).adminUser as string;
    const { userId, variant } = req.body as z.infer<typeof experimentOverrideSchema>;

    const experiment = await prisma.experiment.findUnique({ where: { key } });
    if (!experiment) {
      return res.status(404).json({ error: "experiment_not_found" });
    }

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) {
      return res.status(404).json({ error: "user_not_found" });
    }

    await setExperimentAssignmentOverride({
      experimentId: experiment.id,
      userId,
      variant: variant.trim(),
      requestId: (req as any).requestId,
    });

    await writeAudit({
      actor,
      action: "experiment.override",
      entityType: "experiment",
      entityId: experiment.id,
      requestId: (req as any).requestId,
      payloadSummary: { key, userId, variant: variant.trim() },
    });

    res.json({ ok: true, experimentId: experiment.id, userId, variant: variant.trim() });
  })
);

router.get(
  "/experiments/match-ranking/rollout",
  asyncHandler(async (_req, res) => {
    const key = getMatchRankingExperimentKey();
    const experiment = await prisma.experiment.findUnique({ where: { key } });

    const [assignmentCounts, exposureCounts, outcomeCounts] = experiment
      ? await Promise.all([
          prisma.experimentAssignment.groupBy({
            by: ["variant"],
            where: { experimentId: experiment.id },
            _count: { _all: true },
          }),
          prisma.experimentExposure.groupBy({
            by: ["variant"],
            where: { experimentId: experiment.id },
            _count: { _all: true },
          }),
          prisma.experimentOutcome.groupBy({
            by: ["variant", "type"],
            where: { experimentId: experiment.id },
            _count: { _all: true },
          }),
        ])
      : [[], [], []];

    res.json({
      ok: true,
      key,
      featureFlags: {
        experimentsEnabled: experimentsEnabled(),
        rcfaEnabled: rcfaEnabled(),
        rcfaMatchRankingEnabled: rcfaMatchRankingEnabled(),
        rcfaExplanationsEnabled: rcfaExplanationsEnabled(),
      },
      canonicalBackend: {
        service: "apps/backend",
        legacyService: "packages/api",
      },
      experiment: experiment
        ? {
            id: experiment.id,
            key: experiment.key,
            active: experiment.active,
            startAt: experiment.startAt?.toISOString() ?? null,
            endAt: experiment.endAt?.toISOString() ?? null,
            allocation: summarizeMatchRankingAllocation(experiment.allocation),
          }
        : null,
      assignments: assignmentCounts
        .map((entry) => ({
          variant: entry.variant,
          count: entry._count._all,
        }))
        .sort((left, right) => right.count - left.count || left.variant.localeCompare(right.variant)),
      exposures: exposureCounts
        .map((entry) => ({
          variant: entry.variant,
          count: entry._count._all,
        }))
        .sort((left, right) => right.count - left.count || left.variant.localeCompare(right.variant)),
      outcomes: outcomeCounts
        .map((entry) => ({
          variant: entry.variant,
          type: entry.type,
          count: entry._count._all,
        }))
        .sort((left, right) => right.count - left.count || left.variant.localeCompare(right.variant)),
    });
  }),
);

router.get(
  "/experiments/chemistry-rerank/evaluation",
  asyncHandler(async (_req, res) => {
    const item = await buildChemistryRerankEvaluation();
    res.json({ ok: true, item });
  }),
);

router.get(
  "/experiments/journey/readout",
  asyncHandler(async (_req, res) => {
    const item = await buildJourneyExperimentReadout();
    res.json({ ok: true, item });
  }),
);

// Selfies ---------------------------------------------------------------------
router.get("/selfies/pending", asyncHandler(async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { selfieStatus: { in: [...SELFIE_PENDING_STATUSES] } },
    select: {
      id: true,
      email: true,
      selfieUploadedAt: true,
      selfieStatus: true,
      selfieReviewReason: true,
      selfieLastCheckedAt: true,
    },
    orderBy: { selfieUploadedAt: "desc" },
  });
  const merged = new Map(
    users.map((item) => [item.id, item] as const),
  );

  // If user row updates were skipped (for example due to schema drift), infer pending rows
  // from completed selfie sessions so admins can still review uploads.
  try {
    const sessions = await prisma.selfieVerificationSession.findMany({
      where: {
        status: { in: ["completed", "COMPLETED"] },
        selfieUrl: { not: null },
      },
      select: {
        userId: true,
        completedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            selfieStatus: true,
            selfieUploadedAt: true,
            selfieReviewReason: true,
            selfieLastCheckedAt: true,
          },
        },
      },
      orderBy: { completedAt: "desc" },
      take: 200,
    });

    for (const session of sessions) {
      const user = session.user;
      if (!user) continue;
      const status = (user.selfieStatus ?? "").toLowerCase();
      if (status === "approved" || status === "rejected") {
        continue;
      }
      if (merged.has(user.id)) {
        continue;
      }
      merged.set(user.id, {
        id: user.id,
        email: user.email,
        selfieUploadedAt: user.selfieUploadedAt ?? session.completedAt ?? null,
        selfieStatus: "pending",
        selfieReviewReason: user.selfieReviewReason ?? "session_completed",
        selfieLastCheckedAt: user.selfieLastCheckedAt ?? null,
      });
    }
  } catch (error) {
    if (!isMissingTableError(error, "selfie_verification_sessions") && !isMissingColumnError(error)) {
      throw error;
    }
    console.warn("[admin] selfie session fallback skipped due to schema mismatch");
  }

  const items = Array.from(merged.values()).sort((a, b) => {
    const left = a.selfieUploadedAt ? new Date(a.selfieUploadedAt).getTime() : 0;
    const right = b.selfieUploadedAt ? new Date(b.selfieUploadedAt).getTime() : 0;
    return right - left;
  });
  res.json({ items });
}));

router.get("/selfies/recent", asyncHandler(async (req, res) => {
  const limit = Math.min(toInt(req.query.limit as string | undefined, 50), 200);
  const users = await prisma.user.findMany({
    where: { selfieStatus: { in: [...SELFIE_REVIEWED_STATUSES] } },
    select: {
      id: true,
      email: true,
      selfieUploadedAt: true,
      selfieStatus: true,
      selfieReviewReason: true,
      selfieLastCheckedAt: true,
    },
    orderBy: [{ selfieLastCheckedAt: "desc" }, { selfieUploadedAt: "desc" }],
    take: limit,
  });
  res.json({ items: users });
}));

router.get("/selfies/:userId", asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  let user: { selfieUrl: string | null } | null = null;
  let latestSessionSelfieUrl: string | null = null;
  try {
    user = await prisma.user.findUnique({
      where: { id: userId },
      select: { selfieUrl: true },
    });
  } catch (error) {
    if (!isMissingColumnError(error, "selfie_url") && !isMissingColumnError(error, "selfieUrl")) {
      throw error;
    }
  }
  const selfieKeys = new Set<string>(deriveSelfieKeyCandidates(user?.selfieUrl));
  try {
    const latestSession = await prisma.selfieVerificationSession.findFirst({
      where: { userId, status: { in: ["completed", "COMPLETED"] }, selfieUrl: { not: null } },
      select: { selfieUrl: true },
      orderBy: { completedAt: "desc" },
    });
    latestSessionSelfieUrl = latestSession?.selfieUrl ?? null;
    const fallbackKeys = deriveSelfieKeyCandidates(latestSession?.selfieUrl ?? null);
    for (const key of fallbackKeys) {
      selfieKeys.add(key);
    }
  } catch (error) {
    if (!isMissingTableError(error, "selfie_verification_sessions") && !isMissingColumnError(error)) {
      throw error;
    }
  }

  const keyCandidates = Array.from(selfieKeys);
  const directPreviewUrl = deriveDirectSelfieUrl(user?.selfieUrl) ?? deriveDirectSelfieUrl(latestSessionSelfieUrl);
  if (!keyCandidates.length) {
    if (directPreviewUrl) {
      return res.redirect(directPreviewUrl);
    }
    return res.status(404).json({ error: "not_found" });
  }

  let lastMissingError: unknown = null;
  let lastHardError: unknown = null;
  let needsReupload = false;
  for (const selfieKey of keyCandidates) {
    try {
      const selfieBytes = await downloadSelfieBytes(selfieKey, userId);
      res.setHeader("Content-Type", contentTypeFromSelfieKey(selfieKey));
      res.send(selfieBytes);
      return;
    } catch (error: any) {
      if (error?.message === "selfie_needs_reupload") {
        needsReupload = true;
        continue;
      }
      if (isSelfieBlobMissingError(error)) {
        lastMissingError = error;
        continue;
      }
      lastHardError = error;
      continue;
    }
  }

  if (needsReupload) {
    return res.status(400).json({ error: "selfie_needs_reupload" });
  }

  if (lastHardError && !lastMissingError) {
    if (directPreviewUrl) {
      console.warn("[admin] selfie download failed; using direct URL fallback", {
        userId,
        selfieKeys: keyCandidates,
      });
      return res.redirect(directPreviewUrl);
    }
    console.error("[admin] selfie download error:", (lastHardError as any)?.message || lastHardError);
    return res.status(500).json({ error: "download_failed" });
  }

  if (lastMissingError) {
    const message =
      typeof (lastMissingError as { message?: unknown }).message === "string"
        ? (lastMissingError as { message?: string }).message
        : String(lastMissingError);
    console.warn("[admin] selfie preview missing", { userId, selfieKeys: keyCandidates, error: message });
  }
  return res.status(404).json({ error: "not_found" });
}));

router.post("/selfies/:userId/approve", validateResource({ params: z.object({ userId: z.string().uuid() }), body: notesSchema.optional() }), asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  const actor = (req as any).adminUser as string;
  const notes = (req.body?.notes as string | undefined)?.trim();

  const result = await prisma.$transaction(async (tx) => {
    const before = await tx.user.findUnique({
      where: { id: userId },
      select: SELFIE_VERIFICATION_TRANSITION_SELECT,
    });
    if (!before) {
      return { before: null, updated: null };
    }

    const updated = await tx.user.update({
      where: { id: userId },
      data: {
        selfieStatus: "approved",
        selfieReviewReason: notes ?? "manual_approved",
        selfieLastCheckedAt: new Date(),
      },
      select: SELFIE_VERIFICATION_TRANSITION_SELECT,
    });

    if (before.selfieStatus !== updated.selfieStatus) {
      await emitUserVerificationUpdated(tx, {
        userId,
        phoneVerified: updated.phoneVerified,
        selfieStatus: updated.selfieStatus ?? null,
        previous: {
          phoneVerified: before.phoneVerified,
          selfieStatus: before.selfieStatus ?? null,
        },
        source: "selfie_admin",
      });
    }

    return { before, updated };
  });

  if (!result.before || !result.updated) {
    return res.status(404).json({ error: "not_found" });
  }

  await maybeHandleAcceptedUser(userId);

    await writeAudit({
      actor,
      action: "selfie.approve",
      entityType: "user",
      entityId: userId,
      before: buildSelfieVerificationAuditSnapshot(result.before),
      after: buildSelfieVerificationAuditSnapshot(result.updated),
      notes,
      requestId: (req as any).requestId,
      payloadSummary: { userId, status: "approved" }
    });

  res.json({ ok: true });
}));

router.post("/selfies/:userId/reject", validateResource({ params: z.object({ userId: z.string().uuid() }), body: reasonSchema.optional() }), asyncHandler(async (req, res) => {
  const userId = req.params.userId;
  const actor = (req as any).adminUser as string;
  const reason = (req.body?.reason as string | undefined)?.trim() || "manual_rejected";

  const result = await prisma.$transaction(async (tx) => {
    const before = await tx.user.findUnique({
      where: { id: userId },
      select: SELFIE_VERIFICATION_TRANSITION_SELECT,
    });
    if (!before) {
      return { before: null, updated: null };
    }

    const updated = await tx.user.update({
      where: { id: userId },
      data: {
        selfieStatus: "rejected",
        selfieReviewReason: reason,
        selfieLastCheckedAt: new Date(),
      },
      select: SELFIE_VERIFICATION_TRANSITION_SELECT,
    });

    if (before.selfieStatus !== updated.selfieStatus) {
      await emitUserVerificationUpdated(tx, {
        userId,
        phoneVerified: updated.phoneVerified,
        selfieStatus: updated.selfieStatus ?? null,
        previous: {
          phoneVerified: before.phoneVerified,
          selfieStatus: before.selfieStatus ?? null,
        },
        source: "selfie_admin",
      });
    }

    return { before, updated };
  });

  if (!result.before || !result.updated) {
    return res.status(404).json({ error: "not_found" });
  }

    await writeAudit({
      actor,
      action: "selfie.reject",
      entityType: "user",
      entityId: userId,
      before: buildSelfieVerificationAuditSnapshot(result.before),
      after: buildSelfieVerificationAuditSnapshot(result.updated),
      notes: reason,
      requestId: (req as any).requestId,
      payloadSummary: { userId, status: "rejected" }
    });

  res.json({ ok: true });
}));

// Users -----------------------------------------------------------------------
router.get("/users", asyncHandler(async (req, res) => {
  const limit = toInt(req.query.limit as string | undefined, 50);
  const query = (req.query.query as string | undefined)?.trim();

  const where: Prisma.UserWhereInput = {};
  if (query) {
    const normalizedEmail = normalizeEmail(query);
    const or: Prisma.UserWhereInput[] = [
      { email: normalizedEmail ?? query },
      { phone: query },
      { phoneNumber: query },
    ];
    if (UUID_PATTERN.test(query)) {
      or.push({ id: query });
    }
    where.OR = or;
  }

  const users = await prisma.user.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: limit,
    select: {
      id: true,
      email: true,
      verified: true,
      verifiedAt: true,
      phone: true,
      phoneNumber: true,
      phoneVerified: true,
      phoneVerifiedAt: true,
      selfieStatus: true,
      selfieUploadedAt: true,
      planStatus: true,
      membershipActiveUntil: true,
      membershipStatus: true,
      membershipSource: true,
      createdAt: true,
      verificationStatus: {
        select: {
          provider: true,
          status: true,
        },
      },
    },
  });

  const items = users.map((user) => {
    const { verificationStatus, ...rest } = user;
    const summary = buildVerificationLevel({
      phoneVerified: user.phoneVerified,
      selfieStatus: user.selfieStatus,
      documentStatus: countableDocumentStatus(verificationStatus),
    });
    return {
      ...rest,
      verificationLevel: summary.verificationLevel,
    };
  });

  res.json({ items });
}));

router.post(
  "/users/:id/plan",
  validateResource({ params: idParamSchema, body: userPlanOverrideSchema }),
  asyncHandler(async (req, res) => {
    const userId = req.params.id;
    const actor = (req as any).adminUser as string;
    const payload = userPlanOverrideSchema.parse(req.body ?? {});
    const complimentaryMonths = payload.complimentaryMonths ?? 0;

    const before = await prisma.user.findUnique({ where: { id: userId }, select: ADMIN_MUTATION_USER_SELECT });
    if (!before) {
      return res.status(404).json({ error: "not_found" });
    }

    let after = before;

    if (payload.tier === "FREE") {
      after = await prisma.user.update({
        where: { id: userId },
        data: {
          planStatus: "inactive",
          membershipStatus: "INACTIVE",
          membershipActiveUntil: null,
          membershipSource: null,
        },
        select: ADMIN_MUTATION_USER_SELECT,
      });
    } else if (complimentaryMonths > 0) {
      const source = payload.tier === "FOUNDING" ? "FOUNDING" : "REFERRAL";
      const type = payload.tier === "FOUNDING" ? "FOUNDING" : "REFERRAL";
      await applyMembershipCredit({
        userId,
        months: complimentaryMonths,
        source,
        type,
        metadata: {
          reason: "admin_plan_override",
          tier: payload.tier,
          grantedBy: actor,
        },
      });
      after = await prisma.user.update({
        where: { id: userId },
        data: {
          planStatus: "inactive",
          membershipStatus: "ACTIVE",
          membershipSource: source,
        },
        select: ADMIN_MUTATION_USER_SELECT,
      });
    } else {
      after = await prisma.user.update({
        where: { id: userId },
        data: {
          planStatus: "active_paid",
          membershipStatus: "ACTIVE",
          membershipActiveUntil: null,
          membershipSource: payload.tier === "FOUNDING" ? "FOUNDING" : "PAYPAL",
        },
        select: ADMIN_MUTATION_USER_SELECT,
      });
    }

    await writeAudit({
      actor,
      action: "user.plan_override",
      entityType: "user",
      entityId: userId,
      before,
      after,
      notes: payload.notes ?? undefined,
      requestId: (req as any).requestId,
      payloadSummary: {
        userId,
        tier: payload.tier,
        complimentaryMonths,
      },
    });

    res.json({ ok: true, user: after });
  }),
);

router.post(
  "/users/:id/reset",
  validateResource({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const userId = req.params.id;
    const actor = (req as any).adminUser as string;

    const user = await prisma.user.findUnique({ where: { id: userId }, select: ADMIN_MUTATION_USER_SELECT });
    if (!user) {
      return res.status(404).json({ error: "not_found" });
    }

    await resetUserData({ userId, email: user.email });
    const after = await prisma.user.findUnique({ where: { id: userId }, select: ADMIN_MUTATION_USER_SELECT });

    await writeAudit({
      actor,
      action: "user.reset",
      entityType: "user",
      entityId: userId,
      before: user,
      after: after ?? undefined,
      requestId: (req as any).requestId,
      payloadSummary: { userId }
    });

    res.json({ ok: true });
  }),
);

router.post(
  "/users/reset-by-email",
  validateResource({ body: emailSchema }),
  asyncHandler(async (req, res) => {
    const { email } = emailSchema.parse(req.body ?? {});
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      return res.status(400).json({ error: "invalid_email" });
    }
    const actor = (req as any).adminUser as string;

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: ADMIN_MUTATION_USER_SELECT });
    if (!user) {
      return res.status(404).json({ error: "not_found" });
    }

    await resetUserData({ userId: user.id, email: user.email });
    const after = await prisma.user.findUnique({ where: { id: user.id }, select: ADMIN_MUTATION_USER_SELECT });

    await writeAudit({
      actor,
      action: "user.reset",
      entityType: "user",
      entityId: user.id,
      before: user,
      after: after ?? undefined,
      requestId: (req as any).requestId,
      payloadSummary: { userId: user.id, email: normalizedEmail }
    });

    res.json({ ok: true });
  }),
);

router.post(
  "/users/:id/delete",
  validateResource({ params: idParamSchema }),
  asyncHandler(async (req, res) => {
    const userId = req.params.id;
    const actor = (req as any).adminUser as string;

    const user = await prisma.user.findUnique({ where: { id: userId }, select: ADMIN_MUTATION_USER_SELECT });
    if (!user) {
      return res.status(404).json({ error: "not_found" });
    }

    await purgeUserAssociations({ userId: user.id, email: user.email });
    try {
      await deleteUserWithIdentityTombstone(user);
    } catch (error) {
      if (!isForeignKeyConstraintError(error)) {
        throw error;
      }
      return res.status(409).json({ error: "cannot_delete_user_due_to_related_records" });
    }

    await writeAudit({
      actor,
      action: "user.delete",
      entityType: "user",
      entityId: user.id,
      before: user,
      requestId: (req as any).requestId,
      payloadSummary: { userId: user.id, email: normalizeEmail(user.email) }
    });

    res.json({ ok: true });
  }),
);

router.post(
  "/users/delete-by-email",
  validateResource({ body: emailSchema }),
  asyncHandler(async (req, res) => {
    const { email } = emailSchema.parse(req.body ?? {});
    const normalizedEmail = normalizeEmail(email);
    if (!normalizedEmail) {
      return res.status(400).json({ error: "invalid_email" });
    }
    const actor = (req as any).adminUser as string;

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail }, select: ADMIN_MUTATION_USER_SELECT });
    if (!user) {
      return res.status(404).json({ error: "not_found" });
    }

    await purgeUserAssociations({ userId: user.id, email: user.email });
    try {
      await deleteUserWithIdentityTombstone(user);
    } catch (error) {
      if (!isForeignKeyConstraintError(error)) {
        throw error;
      }
      return res.status(409).json({ error: "cannot_delete_user_due_to_related_records" });
    }

    await writeAudit({
      actor,
      action: "user.delete",
      entityType: "user",
      entityId: user.id,
      before: user,
      requestId: (req as any).requestId,
      payloadSummary: { userId: user.id, email: normalizedEmail }
    });

    res.json({ ok: true });
  }),
);

// Pilot launch ----------------------------------------------------------------
router.get(
  "/pilot/regions",
  asyncHandler(async (_req, res) => {
    const regions = await listRegionLaunchConfigs();
    const items = regions.map((region) => {
      const adminRegion = normalizeTexasAdminRegion(region);
      const gateConfig = buildLaunchGateConfigForRegion(adminRegion);
      return {
        regionKey: adminRegion.regionKey,
        name: adminRegion.name,
        centerLat: adminRegion.centerLat,
        centerLng: adminRegion.centerLng,
        radiusMiles: adminRegion.radiusMiles,
        mode: adminRegion.mode,
        regionEnabled: adminRegion.regionEnabled,
        admitsPaused: adminRegion.admitsPaused,
        invitesPaused: adminRegion.invitesPaused,
        newMemberDailyCap: adminRegion.newMemberDailyCap,
        activeMemberCap: adminRegion.activeMemberCap,
        fallbackMessage: adminRegion.fallbackMessage,
        autoPromoteEnabled: adminRegion.autoPromoteEnabled,
        promoteCriteria: adminRegion.promoteCriteriaJson ?? null,
        pilotCities: gateConfig.pilotCities,
        zipPrefixes: gateConfig.zipPrefixesInPilot,
        updatedAt: adminRegion.updatedAt,
      };
    });
    res.json({ items });
  }),
);

router.post(
  "/pilot/regions",
  validateResource({ body: regionConfigSchema }),
  asyncHandler(async (req, res) => {
    const payload = regionConfigSchema.parse(req.body ?? {});
    const actor = (req as any).adminUser as string;
    const regionKey = normalizeRegionKey(payload.regionKey);
    if (!regionKey) {
      return res.status(400).json({ error: "invalid_region_key" });
    }

    const isTexas = isTexasLaunchRegion(regionKey);
    if (isTexas && payload.mode && payload.mode !== "PUBLIC") {
      return res.status(409).json(texasAdminControlsLockedResponse(regionKey));
    }

    const pilotCities = sanitizePilotCities(payload.pilotCities ?? []);
    const zipPrefixes = sanitizeZipPrefixes(payload.zipPrefixes ?? []);
    const existing = await prisma.regionLaunchConfig.findUnique({ where: { regionKey } });
    const update: Prisma.RegionLaunchConfigUpdateInput = {
      name: isTexas ? TEXAS_LAUNCH_REGION_NAME : payload.name,
      centerLat: payload.centerLat,
      centerLng: payload.centerLng,
      radiusMiles: payload.radiusMiles,
      updatedByAdminId: actor,
      pilotCitiesJson: pilotCities,
      zipPrefixesJson: zipPrefixes,
    };
    if (payload.mode) {
      update.mode = (isTexas ? "PUBLIC" : payload.mode) as LaunchAccessMode;
    } else if (isTexas) {
      update.mode = "PUBLIC";
    }
    if (isTexas) {
      update.regionEnabled = true;
      update.admitsPaused = false;
      update.invitesPaused = false;
      update.newMemberDailyCap = null;
      update.activeMemberCap = null;
      update.fallbackMessage = null;
    }
    if (typeof payload.autoPromoteEnabled === "boolean") {
      update.autoPromoteEnabled = payload.autoPromoteEnabled;
    }
    if (payload.promoteCriteria) {
      update.promoteCriteriaJson = payload.promoteCriteria;
    }

    const createdOrUpdated = await prisma.regionLaunchConfig.upsert({
      where: { regionKey },
      create: {
        regionKey,
        name: isTexas ? TEXAS_LAUNCH_REGION_NAME : payload.name,
        centerLat: payload.centerLat,
        centerLng: payload.centerLng,
        radiusMiles: payload.radiusMiles,
        mode: (isTexas ? "PUBLIC" : payload.mode ?? "INVITE_ONLY") as LaunchAccessMode,
        regionEnabled: isTexas ? true : undefined,
        admitsPaused: isTexas ? false : undefined,
        invitesPaused: isTexas ? false : undefined,
        newMemberDailyCap: isTexas ? null : undefined,
        activeMemberCap: isTexas ? null : undefined,
        fallbackMessage: isTexas ? null : undefined,
        autoPromoteEnabled: payload.autoPromoteEnabled ?? false,
        promoteCriteriaJson: payload.promoteCriteria ?? Prisma.DbNull,
        updatedByAdminId: actor,
        pilotCitiesJson: pilotCities,
        zipPrefixesJson: zipPrefixes,
      },
      update,
    });
    const adminRegion = normalizeTexasAdminRegion(createdOrUpdated);

    await writeAudit({
      actor,
      action: existing ? "launch.region.update" : "launch.region.create",
      entityType: "region_launch_config",
      entityId: regionKey,
      before: existing ?? undefined,
      after: createdOrUpdated,
      requestId: (req as any).requestId,
      payloadSummary: {
        regionKey,
        mode: adminRegion.mode,
        radiusMiles: createdOrUpdated.radiusMiles,
        pilotCitiesCount: pilotCities.length,
        zipPrefixesCount: zipPrefixes.length,
      },
    });

    const gateConfig = buildLaunchGateConfigForRegion(adminRegion);
    res.json({
      ok: true,
      item: {
        regionKey: adminRegion.regionKey,
        name: adminRegion.name,
        centerLat: adminRegion.centerLat,
        centerLng: adminRegion.centerLng,
        radiusMiles: adminRegion.radiusMiles,
        mode: adminRegion.mode,
        regionEnabled: adminRegion.regionEnabled,
        admitsPaused: adminRegion.admitsPaused,
        invitesPaused: adminRegion.invitesPaused,
        newMemberDailyCap: adminRegion.newMemberDailyCap,
        activeMemberCap: adminRegion.activeMemberCap,
        fallbackMessage: adminRegion.fallbackMessage,
        autoPromoteEnabled: adminRegion.autoPromoteEnabled,
        promoteCriteria: adminRegion.promoteCriteriaJson ?? null,
        pilotCities: gateConfig.pilotCities,
        zipPrefixes: gateConfig.zipPrefixesInPilot,
        updatedAt: adminRegion.updatedAt,
      },
    });
  }),
);

router.get(
  "/pilot/:regionKey",
  validateResource({ params: regionParamSchema }),
  asyncHandler(async (req, res) => {
    const { regionKey } = regionParamSchema.parse(req.params);
    const region = await getRegionLaunchConfig(regionKey);
    const adminRegion = normalizeTexasAdminRegion(region);
    const { records } = await refreshPilotKpis(adminRegion, 7);
    const eligibility = evaluatePromotionEligibility(adminRegion, records);

    res.json({
      regionKey: adminRegion.regionKey,
      name: adminRegion.name,
      mode: adminRegion.mode,
      inviteRequired: adminRegion.mode === "INVITE_ONLY",
      regionEnabled: adminRegion.regionEnabled,
      admitsPaused: adminRegion.admitsPaused,
      invitesPaused: adminRegion.invitesPaused,
      newMemberDailyCap: adminRegion.newMemberDailyCap,
      activeMemberCap: adminRegion.activeMemberCap,
      fallbackMessage: adminRegion.fallbackMessage,
      radiusMiles: adminRegion.radiusMiles,
      centerLat: adminRegion.centerLat,
      centerLng: adminRegion.centerLng,
      autoPromoteEnabled: adminRegion.autoPromoteEnabled,
      promoteCriteria: adminRegion.promoteCriteriaJson ?? null,
      pilotCities: buildLaunchGateConfigForRegion(adminRegion).pilotCities,
      zipPrefixes: buildLaunchGateConfigForRegion(adminRegion).zipPrefixesInPilot,
      kpis: {
        daily: records,
        latest: records.length ? records[records.length - 1] : null,
      },
      eligibleForPublic: eligibility.eligibleForPublic,
      consecutiveDays: eligibility.consecutiveDays,
      criteria: eligibility.criteria,
    });
  }),
);

router.post(
  "/pilot/:regionKey/mode",
  validateResource({ params: regionParamSchema, body: launchModeSchema }),
  asyncHandler(async (req, res) => {
    const { regionKey } = regionParamSchema.parse(req.params);
    const { mode, autoPromoteEnabled, promoteCriteria } = launchModeSchema.parse(req.body ?? {});
    const actor = (req as any).adminUser as string;

    if (isTexasLaunchRegion(regionKey) && mode !== "PUBLIC") {
      return res.status(409).json(texasAdminControlsLockedResponse(regionKey));
    }

    const region = await getRegionLaunchConfig(regionKey);
    const update: Prisma.RegionLaunchConfigUpdateInput = {
      mode: mode as LaunchAccessMode,
      updatedByAdminId: actor,
    };
    if (isTexasLaunchRegion(region.regionKey)) {
      update.mode = "PUBLIC";
      update.regionEnabled = true;
      update.admitsPaused = false;
      update.invitesPaused = false;
      update.newMemberDailyCap = null;
      update.activeMemberCap = null;
      update.fallbackMessage = null;
    }

    if (typeof autoPromoteEnabled === "boolean") {
      update.autoPromoteEnabled = autoPromoteEnabled;
    }
    if (promoteCriteria) {
      update.promoteCriteriaJson = promoteCriteria;
    }

    const updated = await prisma.regionLaunchConfig.update({
      where: { regionKey: region.regionKey },
      data: update,
    });
    const adminUpdated = normalizeTexasAdminRegion(updated);

    await writeAudit({
      actor,
      action: "launch.mode.update",
      entityType: "region_launch_config",
      entityId: region.regionKey,
      before: region,
      after: adminUpdated,
      requestId: (req as any).requestId,
      payloadSummary: { mode, autoPromoteEnabled, promoteCriteria },
    });

    res.json({ ok: true, item: adminUpdated });
  }),
);

// Invites ---------------------------------------------------------------------
router.post(
  "/invites/campaigns",
  validateResource({ body: inviteCampaignSchema }),
  asyncHandler(async (req, res) => {
    const payload = inviteCampaignSchema.parse(req.body ?? {});
    const actor = (req as any).adminUser as string;
    const maxPilotInviteBatch = getMaxPilotInviteBatch();

    if (payload.maxUses == null) {
      return res.status(400).json({
        error: "pilot_batch_max_uses_required",
        message: "Campaign max uses must be set explicitly for invite-only cohort batches.",
      });
    }
    if (payload.maxUses > maxPilotInviteBatch) {
      return res.status(400).json({
        error: "pilot_batch_limit_exceeded",
        message: `Campaign max uses exceeds the pilot batch limit (${maxPilotInviteBatch}).`,
      });
    }

    const gate = await getFirstCohortActivationGate();
    if (!gate.allowed) {
      return res.status(409).json({
        error: "pilot_activation_blocked",
        blockers: gate.blockers,
        latestSignoff: gate.latestSignoff,
        drills: gate.drillSummary,
      });
    }

    const campaign = await prisma.inviteCampaign.create({
      data: {
        name: payload.name,
        source: payload.source,
        maxUses: payload.maxUses ?? null,
        expiresAt: parseOptionalDate(payload.expiresAt),
      },
    });

    const token = generateInviteToken();
    const invite = await prisma.invite.create({
      data: {
        tokenHash: hashInviteToken(token),
        campaignId: campaign.id,
        maxUses: payload.inviteMaxUses ?? null,
        expiresAt: parseOptionalDate(payload.expiresAt),
        createdByAdminId: actor,
      },
    });

    await writeAudit({
      actor,
      action: "invite_campaign.create",
      entityType: "invite_campaign",
      entityId: campaign.id,
      after: campaign,
      requestId: (req as any).requestId,
      payloadSummary: { name: campaign.name, source: campaign.source },
    });

    await writeAudit({
      actor,
      action: "invite.create",
      entityType: "invite",
      entityId: invite.id,
      after: invite,
      requestId: (req as any).requestId,
      payloadSummary: { campaignId: campaign.id, maxUses: invite.maxUses },
    });

    const inviteUrl = buildInviteUrl(token);
    res.json({
      ok: true,
      campaign,
      invite,
      inviteToken: token,
      inviteUrl,
      qrPayload: inviteUrl,
    });
  }),
);

router.post(
  "/invites",
  validateResource({ body: inviteSchema }),
  asyncHandler(async (req, res) => {
    const payload = inviteSchema.parse(req.body ?? {});
    const actor = (req as any).adminUser as string;
    const intendedEmail = normalizeEmail(payload.intendedEmail ?? null);

    if (payload.campaignId) {
      const campaignExists = await prisma.inviteCampaign.findUnique({ where: { id: payload.campaignId } });
      if (!campaignExists) {
        return res.status(404).json({ error: "campaign_not_found" });
      }
    }

    const token = generateInviteToken();
    const invite = await prisma.invite.create({
      data: {
        tokenHash: hashInviteToken(token),
        campaignId: payload.campaignId ?? null,
        maxUses: payload.maxUses ?? null,
        expiresAt: parseOptionalDate(payload.expiresAt),
        intendedEmail,
        intendedPhone: payload.intendedPhone ?? null,
        createdByAdminId: actor,
      },
    });

    await writeAudit({
      actor,
      action: "invite.create",
      entityType: "invite",
      entityId: invite.id,
      after: invite,
      requestId: (req as any).requestId,
      payloadSummary: { campaignId: invite.campaignId, maxUses: invite.maxUses },
    });

    const inviteUrl = buildInviteUrl(token);
    res.json({
      ok: true,
      invite,
      inviteToken: token,
      inviteUrl,
      qrPayload: inviteUrl,
    });
  }),
);

// Referrals -------------------------------------------------------------------
router.get(
  "/referrals/metrics",
  asyncHandler(async (req, res) => {
    const regionKey = typeof req.query.region === "string" ? req.query.region : null;
    const config = await getReferralConfig(regionKey);

    const referralDelegate = prisma.referral;
    const creditDelegate = prisma.creditLedger;

    const counts = hasDelegateMethod(referralDelegate, "count")
      ? await Promise.all([
          referralDelegate.count({ where: { status: "PENDING" } }),
          referralDelegate.count({ where: { status: "ACCEPTED" } }),
          referralDelegate.count({ where: { status: "QUALIFIED" } }),
          referralDelegate.count({ where: { status: "REVOKED" } }),
        ])
      : [0, 0, 0, 0];

    const creditTotals = hasDelegateMethod(creditDelegate, "aggregate")
      ? await creditDelegate.aggregate({
          where: { type: { in: ["FOUNDING", "REFERRAL", "REVERSAL"] } },
          _sum: { months: true },
        })
      : { _sum: { months: 0 } };

    const acceptedUsers = await prisma.user.count({
      where: {
        intakeComplete: true,
        phoneVerified: true,
        selfieStatus: "approved",
        launchMode: "IN_PILOT",
      },
    });

    res.json({
      ok: true,
      regionKey: config.regionKey,
      config: {
        foundingMonths: config.foundingMonths,
        referralMonths: config.referralMonths,
        annualReferralCap: config.annualReferralCap,
        minActiveDays: config.minActiveDays,
        minMessages: config.minMessages,
      },
      counts: {
        pending: counts[0],
        accepted: counts[1],
        qualified: counts[2],
        revoked: counts[3],
      },
      credits: {
        totalMonths: creditTotals._sum.months ?? 0,
      },
      acceptedUsers,
    });
  }),
);

router.post(
  "/referrals/config",
  validateResource({ body: referralConfigSchema }),
  asyncHandler(async (req, res) => {
    const payload = referralConfigSchema.parse(req.body ?? {});
    const actor = (req as any).adminUser as string;

    const current = await getReferralConfig();
    const update: Prisma.ReferralConfigUpdateInput = {
      updatedByAdminId: actor,
    };

    if (payload.foundingMonths !== undefined) update.foundingMonths = payload.foundingMonths;
    if (payload.referralMonths !== undefined) update.referralMonths = payload.referralMonths;
    if (payload.annualReferralCap !== undefined) update.annualReferralCap = payload.annualReferralCap;
    if (payload.minActiveDays !== undefined) update.minActiveDays = payload.minActiveDays;
    if (payload.minMessages !== undefined) update.minMessages = payload.minMessages;

    const updated = await prisma.referralConfig.update({
      where: { regionKey: current.regionKey },
      data: update,
    });

    await writeAudit({
      actor,
      action: "referrals.config.update",
      entityType: "referral_config",
      entityId: current.regionKey,
      before: current,
      after: updated,
      requestId: (req as any).requestId,
      payloadSummary: payload,
    });

    res.json({ ok: true, config: updated });
  }),
);

router.post(
  "/referrals/:id/revoke",
  validateResource({ params: idParamSchema, body: reasonSchema.optional() }),
  asyncHandler(async (req, res) => {
    const referralId = req.params.id;
    const actor = (req as any).adminUser as string;
    const reason = (req.body?.reason as string | undefined)?.trim() ?? "admin_revoke";

    const referral = await prisma.referral.findUnique({ where: { id: referralId } });
    if (!referral) {
      return res.status(404).json({ error: "not_found" });
    }

    const updated = await prisma.referral.update({
      where: { id: referralId },
      data: { status: "REVOKED" },
    });

    let reversalApplied = false;
    if (referral.status === "QUALIFIED") {
      const credited = await prisma.creditLedger.findFirst({
        where: {
          userId: referral.referrerUserId,
          type: "REFERRAL",
          metadata: {
            path: ["referralId"],
            equals: referral.id,
          },
        },
        orderBy: { createdAt: "desc" },
      });
      if (credited && credited.months > 0) {
        await applyMembershipCredit({
          userId: referral.referrerUserId,
          months: -credited.months,
          source: "REFERRAL",
          type: "REVERSAL",
          metadata: { referralId: referral.id, reason },
        });
        reversalApplied = true;
      }
    }

    await writeAudit({
      actor,
      action: "referrals.revoke",
      entityType: "referral",
      entityId: referral.id,
      before: referral,
      after: updated,
      requestId: (req as any).requestId,
      notes: reason,
      payloadSummary: { referralId: referral.id, reversalApplied },
    });

    res.json({ ok: true, item: updated, reversalApplied });
  }),
);

// Match ops -------------------------------------------------------------------
router.get(
  "/concierge/workspace",
  asyncHandler(async (req, res) => {
    const query = conciergeWorkspaceQuerySchema.parse(req.query ?? {});
    const viewerAdminId = ((req as any).adminUser as string) ?? null;
    if (viewerAdminId) {
      await recordJourneyExperimentExposure({
        key: "concierge_queue_strategy_v1",
        userId: viewerAdminId,
        surface: "admin_concierge_workspace",
        dedupeKey: query.matchId
          ? `match:${query.matchId}`
          : query.memberId
            ? `member:${query.memberId}`
            : "default",
        requestId: (req as any).requestId,
      });
    }
    const workspace = await buildAdminConciergeWorkspace({
      memberId: query.memberId ?? null,
      matchId: query.matchId ?? null,
      viewerAdminId,
    });

    res.json({
      ok: true,
      workspace,
    });
  }),
);

router.post(
  "/concierge/actions",
  validateResource({ body: conciergeActionCreateSchema }),
  asyncHandler(async (req, res) => {
    const actor = (req as any).adminUser as string;
    const payload = req.body as z.infer<typeof conciergeActionCreateSchema>;
    const workflowStatus = resolveCreateWorkflowStatus(payload.actionType, payload.workflowStatus);
    const { created, superseded } = await prisma.$transaction(async (tx) => {
      const createdAction = await tx.conciergeAction.create({
        data: buildConciergeActionCreateData({
          targetType: payload.targetType,
          targetId: payload.targetId,
          actionType: payload.actionType,
          status: payload.status,
          workflowStatus,
          audience: payload.audience ?? null,
          summary: payload.summary.trim(),
          body: payload.body ?? null,
          reasonTags: payload.reasonTags ?? [],
          draftProvenance: payload.draftProvenance ?? null,
          memberContent: normalizeWarmIntroMemberContent(payload.memberContent),
          draftText: payload.draftText ?? null,
          createdBy: actor,
          updatedBy: actor,
          assignedTo: payload.assignedTo ?? null,
        }),
      });
      const supersededActions = shouldSupersedeWarmIntroPacket({
        actionType: createdAction.actionType,
        targetType: createdAction.targetType,
        workflowStatus: createdAction.workflowStatus,
      })
        ? await supersedeOtherWarmIntroPackets({
            tx,
            targetId: createdAction.targetId,
            exceptId: createdAction.id,
            actor,
          })
        : [];
      return { created: createdAction, superseded: supersededActions };
    });

    await writeAudit({
      actor,
      action: "concierge_action.create",
      entityType: "concierge_action",
      entityId: created.id,
      after: created,
      requestId: (req as any).requestId,
      payloadSummary: {
        targetType: created.targetType,
        targetId: created.targetId,
        actionType: created.actionType,
        status: created.status,
        workflowStatus: created.workflowStatus,
        audience: created.audience,
        assignedTo: created.assignedTo,
        draftProvenance: created.draftProvenanceJson,
        summary: created.summary,
      },
    });

    for (const change of superseded) {
      await writeAudit({
        actor,
        action: "concierge_intro.superseded",
        entityType: "concierge_action",
        entityId: change.after.id,
        before: change.before,
        after: change.after,
        requestId: (req as any).requestId,
        payloadSummary: {
          targetType: change.after.targetType,
          targetId: change.after.targetId,
          actionType: change.after.actionType,
          workflowStatus: change.after.workflowStatus,
          summary: change.after.summary,
        },
      });
    }

    await recordJourneyExperimentOutcome({
      key: "concierge_queue_strategy_v1",
      userId: actor,
      type: "concierge_queue_strategy.action_saved",
      dedupeKey: `action:${created.id}:saved`,
      meta: {
        actionId: created.id,
        targetType: created.targetType,
        targetId: created.targetId,
        actionType: created.actionType,
        status: created.status,
      } as Prisma.InputJsonValue,
      requestId: (req as any).requestId,
    });
    if (created.assignedTo) {
      await recordJourneyExperimentOutcome({
        key: "concierge_queue_strategy_v1",
        userId: actor,
        type: "concierge_queue_strategy.action_claimed",
        dedupeKey: `action:${created.id}:claimed:${created.assignedTo}`,
        meta: {
          actionId: created.id,
          assignedTo: created.assignedTo,
          targetType: created.targetType,
          targetId: created.targetId,
        } as Prisma.InputJsonValue,
        requestId: (req as any).requestId,
      });
    }
    if (created.status === "resolved" || created.status === "closed") {
      await recordJourneyExperimentOutcome({
        key: "concierge_queue_strategy_v1",
        userId: actor,
        type: "concierge_queue_strategy.action_completed",
        dedupeKey: `action:${created.id}:completed`,
        meta: {
          actionId: created.id,
          status: created.status,
          targetType: created.targetType,
          targetId: created.targetId,
        } as Prisma.InputJsonValue,
        requestId: (req as any).requestId,
      });
    }

    res.status(201).json({ ok: true, item: serializeConciergeAction(created) });
  }),
);

router.patch(
  "/concierge/actions/:id",
  validateResource({ params: idParamSchema, body: conciergeActionPatchSchema }),
  asyncHandler(async (req, res) => {
    const actor = (req as any).adminUser as string;
    const id = req.params.id;
    const payload = req.body as z.infer<typeof conciergeActionPatchSchema>;
    const current = await prisma.conciergeAction.findUnique({ where: { id } });
    if (!current) {
      return res.status(404).json({ error: "not_found" });
    }

    const nextActionType = payload.actionType ?? current.actionType;
    const patchIssues = getConciergeActionPatchIssues(nextActionType, payload);
    if (patchIssues.length) {
      return res.status(400).json({
        error: "invalid_request",
        details: patchIssues.map((issue) => ({
          path: [issue.path],
          message: issue.message,
        })),
      });
    }
    const nextWorkflowStatus =
      payload.workflowStatus === undefined
        ? current.workflowStatus ?? null
        : resolveCreateWorkflowStatus(nextActionType, payload.workflowStatus);
    const { updated, superseded } = await prisma.$transaction(async (tx) => {
      const updatedAction = await tx.conciergeAction.update({
        where: { id },
        data: buildConciergeActionUpdateData(current, {
          actionType: payload.actionType,
          status: payload.status,
          workflowStatus: nextWorkflowStatus,
          audience: payload.audience,
          summary: payload.summary?.trim(),
          body: payload.body,
          reasonTags: payload.reasonTags,
          draftProvenance: payload.draftProvenance ?? undefined,
          memberContent: normalizeWarmIntroMemberContent(payload.memberContent),
          draftText: payload.draftText,
          updatedBy: actor,
          assignedTo: payload.assignedTo,
        }),
      });
      const supersededActions = shouldSupersedeWarmIntroPacket({
        actionType: updatedAction.actionType,
        targetType: updatedAction.targetType,
        workflowStatus: updatedAction.workflowStatus,
      })
        ? await supersedeOtherWarmIntroPackets({
            tx,
            targetId: updatedAction.targetId,
            exceptId: updatedAction.id,
            actor,
          })
        : [];
      return { updated: updatedAction, superseded: supersededActions };
    });

    await writeAudit({
      actor,
      action: "concierge_action.update",
      entityType: "concierge_action",
      entityId: updated.id,
      before: current,
      after: updated,
      requestId: (req as any).requestId,
      payloadSummary: {
        targetType: updated.targetType,
        targetId: updated.targetId,
        actionType: updated.actionType,
        status: updated.status,
        workflowStatus: updated.workflowStatus,
        audience: updated.audience,
        assignedTo: updated.assignedTo,
        draftProvenance: updated.draftProvenanceJson,
        summary: updated.summary,
      },
    });

    for (const change of superseded) {
      await writeAudit({
        actor,
        action: "concierge_intro.superseded",
        entityType: "concierge_action",
        entityId: change.after.id,
        before: change.before,
        after: change.after,
        requestId: (req as any).requestId,
        payloadSummary: {
          targetType: change.after.targetType,
          targetId: change.after.targetId,
          actionType: change.after.actionType,
          workflowStatus: change.after.workflowStatus,
          summary: change.after.summary,
        },
      });
    }

    await recordJourneyExperimentOutcome({
      key: "concierge_queue_strategy_v1",
      userId: actor,
      type: "concierge_queue_strategy.action_saved",
      dedupeKey: `action:${updated.id}:saved`,
      meta: {
        actionId: updated.id,
        targetType: updated.targetType,
        targetId: updated.targetId,
        actionType: updated.actionType,
        status: updated.status,
      } as Prisma.InputJsonValue,
      requestId: (req as any).requestId,
    });
    if (updated.assignedTo && current.assignedTo !== updated.assignedTo) {
      await recordJourneyExperimentOutcome({
        key: "concierge_queue_strategy_v1",
        userId: actor,
        type: "concierge_queue_strategy.action_claimed",
        dedupeKey: `action:${updated.id}:claimed:${updated.assignedTo}`,
        meta: {
          actionId: updated.id,
          assignedTo: updated.assignedTo,
          targetType: updated.targetType,
          targetId: updated.targetId,
        } as Prisma.InputJsonValue,
        requestId: (req as any).requestId,
      });
    }
    if (
      (updated.status === "resolved" || updated.status === "closed") &&
      updated.status !== current.status
    ) {
      await recordJourneyExperimentOutcome({
        key: "concierge_queue_strategy_v1",
        userId: actor,
        type: "concierge_queue_strategy.action_completed",
        dedupeKey: `action:${updated.id}:completed`,
        meta: {
          actionId: updated.id,
          status: updated.status,
          targetType: updated.targetType,
          targetId: updated.targetId,
        } as Prisma.InputJsonValue,
        requestId: (req as any).requestId,
      });
    }

    res.json({ ok: true, item: serializeConciergeAction(updated) });
  }),
);

router.get(
  "/match-ops/metrics",
  asyncHandler(async (req, res) => {
    const limit = toInt(req.query.limit as string | undefined, 7);
    const refresh = toBool(req.query.refresh as string | undefined, false);
    const snapshots = refresh
      ? await refreshRecentMatchSystemKpis(limit)
      : await getRecentMatchSystemKpiHistory({ limit, ensureCoverage: true });
    const latest = snapshots[0] ?? null;
    const alerts = buildMatchOpsAlerts(latest);

    res.json({
      ok: true,
      metrics: {
        latest: latest ? serializeMatchSystemKpi(latest) : null,
        trend: snapshots.map(serializeMatchSystemKpi),
        derivedRates: alerts.derivedRates,
        alerts: alerts.alerts,
      },
    });
  }),
);

router.get(
  "/waitlist/contacts",
  validateResource({ query: waitlistContactListQuerySchema }),
  asyncHandler(async (req, res) => {
    const limit = (req.query as unknown as z.infer<typeof waitlistContactListQuerySchema>).limit;
    const { items, truncated } = await exportWaitlistContacts(limit);

    res.json({
      ok: true,
      generatedAt: new Date().toISOString(),
      count: items.length,
      truncated,
      items,
    });
  }),
);

// Stakes ----------------------------------------------------------------------
router.get("/stakes/active", asyncHandler(async (_req, res) => {
  const stakes = await listActiveStakes();
  const withUsers = await Promise.all(
    stakes.map(async (stake) => {
      const user = stake.userId
        ? await prisma.user.findUnique({ where: { id: stake.userId }, select: { email: true } })
        : null;
      return {
        ...stake,
        email: user?.email ?? null,
      };
    }),
  );
  res.json({ items: withUsers });
}));

router.post("/stakes/:id/void", validateResource({ params: idParamSchema }), asyncHandler(async (req, res) => {
  const stakeId = req.params.id;
  const stake = await prisma.stakeIntent.findUnique({ where: { id: stakeId } });
  if (!stake || stake.provider !== "paypal") {
    return res.status(404).json({ error: "not_found" });
  }
  if (!stake.paypalAuthorizationId) {
    return res.status(400).json({ error: "missing_authorization" });
  }
  let alreadyVoided = false;
  try {
    await voidPaypalAuthorization(stake.paypalAuthorizationId);
  } catch (error: any) {
    console.error("[admin] void paypal auth failed", error?.message || error);
    // PayPal refuses a second void, so an earlier void that released the hold but failed here
    // would otherwise stay stuck. Only an authorization PayPal reports as VOIDED counts.
    const paypalStatus = await getPaypalAuthorizationStatus(stake.paypalAuthorizationId).catch(() => null);
    if (paypalStatus !== "VOIDED") {
      return res.status(502).json({ error: "void_failed" });
    }
    alreadyVoided = true;
  }
  const updated = await updateStakeStatusById(stakeId, "voided");
  await writeAudit({
    actor: (req as any).adminUser as string,
    action: "stake.void",
    entityType: "stake_intent",
    entityId: stakeId,
    before: stake,
    after: updated,
    notes: alreadyVoided ? "admin_void_already_voided" : "admin_void",
    requestId: (req as any).requestId,
    payloadSummary: { stakeId, authorizationId: stake.paypalAuthorizationId }
  });
  console.info("[admin] stake voided", { stakeId, authorizationId: stake.paypalAuthorizationId });
  res.json({ ok: true, item: updated });
}));

// Memberships -----------------------------------------------------------------
router.get("/memberships/past-due", asyncHandler(async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { planStatus: { in: ["past_due", "canceled"] } },
    select: {
      id: true,
      email: true,
      planStatus: true,
      paypalSubscriptionId: true,
    },
    orderBy: { createdAt: "desc" },
  });
  res.json({ items: users });
}));

// Identity status -------------------------------------------------------------
router.get("/identity", asyncHandler(async (req, res) => {
  const state = String(req.query.state || "").trim().toLowerCase();
  const where: any = {};
  if (state === "unverified") {
    where.OR = [{ phoneVerified: false }, { selfieStatus: { notIn: ["approved"] } }];
  } else if (state === "pending") {
    where.OR = [{ selfieStatus: "pending" }, { phoneVerified: false }];
  } else if (state === "rejected") {
    where.selfieStatus = "rejected";
  }
  const users = await prisma.user.findMany({
    where,
    select: {
      id: true,
      email: true,
      phoneVerified: true,
      selfieStatus: true,
      selfieReviewReason: true,
      selfieUploadedAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json({ items: users });
}));

export { router as adminRouter };
