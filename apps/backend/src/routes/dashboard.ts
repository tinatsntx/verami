import { getProfilePhotoLimit } from "../services/memberBenefits";
import { lockMemberSettings } from "../services/memberPreferences";
import { actOnDateJourney } from '../services/dateJourney';
import { mobileEnabled, recordMobileEvent } from '../services/mobileEvents';
import { encodeHistoryCursor, decodeHistoryCursor, beforeCursor } from '../services/historyCursor';
import { excludedMemberIds } from "../services/memberBlocks";
import { createHash } from 'node:crypto';
import { Router, type Request } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { Prisma } from '../prismaClient';

import { chemistryV2Enabled } from '../config/flags';
import { prisma } from '../db/prisma';
import { ensureIntakePhotoProfile } from '../services/intakePhotoProfile';
import { type JourneyExperimentKey } from '../domain/experiments/journeyExperiments';
import { AppError, asyncHandler } from '../middleware/errors';
import { isGodModeRequest } from '../services/godMode';
import {
  CHEMISTRY_RERANK_EXPERIMENT_KEY,
  parseChemistryRerankSummariesFromMatchSlate,
  type ChemistryRerankMemberSummary,
} from '../services/chemistryRerank';
import {
  recordJourneyExperimentExposure,
  recordJourneyExperimentOutcome,
  resolveMemberJourneyExperimentContexts,
} from '../services/journeyExperimentService';
import { resolveMembershipTier } from '../services/membershipTier';
import { isPhoneVerified, resolvePhoneVerifiedAt } from '../services/phoneVerificationState';
import {
  PROFILE_PHOTO_KEY_PREFIX,
  PROFILE_PHOTO_LOCAL_PUBLIC_PREFIX,
  normalizeProfilePhotoUpload,
  normalizeProfilePhotoStorageKey,
  resolveProfilePhotoDisplayUrl,
  uploadProfilePhoto,
  deleteProfilePhoto,
  createProfilePhotoStorageKey,
} from '../services/profilePhotoStorage';
import {
  chemistryScanSessionTtlMinutes,
  chemistryEnabled,
  createChemistryScanSession,
  getChemistryState,
  resetChemistryArtifacts,
  type ChemistrySessionCreateInput,
} from '../services/chemistry';
import { getFaceCheckState } from '../services/faceCheck';
import { getAgentClientFlags } from '../services/agentPersonas';
import { buildMatchOperatingMetricsForUser } from '../services/matchOperatingMetrics';
import { buildMemberActionPlan } from '../services/memberActionPlan';
import {
  deriveWarmIntroResolutionSnapshot,
  deriveWarmIntroViewerResolution,
  getWarmIntroMemberState,
  serializeWarmIntroPacket,
  upsertWarmIntroMemberState,
  warmIntroMatchesAudience,
  WARM_INTRO_ACTION_TYPE,
  type WarmIntroConversationSignals,
  type WarmIntroMemberSide,
  type WarmIntroPacketRecord,
  type WarmIntroResponseIntent,
} from '../services/conciergeActionLog';
import {
  normalizePlanResponseIntent,
  serializePlanResponseState,
  type PlanResponseIntent,
} from '../services/planResponseLoop';
import {
  normalizeDateDaySignalKind,
  serializeDateDayViewerState,
  type DateDaySignalKind,
} from '../services/dateDayLoop';
import {
  normalizeOutcomeResolutionIntent,
  serializeOutcomeResolutionState,
  type OutcomeResolutionIntent,
} from '../services/outcomeResolutionLoop';
import { buildDashboardOutcomeAlignmentSummary } from '../services/outcomeAlignmentLoop';
import {
  buildDashboardNextStepSummary,
  normalizeNextStepIntent,
  serializeNextStepViewerState,
  type NextStepIntent,
} from '../services/nextStepAlignmentLoop';

export const dashboardRouter = Router();

const quickProfileUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80).optional(),
    pronouns: z.string().trim().max(64).optional().nullable(),
    city: z.string().trim().max(80).optional().nullable(),
    state: z.string().trim().max(80).optional().nullable(),
    headline: z.string().trim().max(160).optional().nullable(),
    lookingFor: z.string().trim().max(280).optional().nullable(),
    bio: z.string().trim().max(2000).optional().nullable(),
  })
  .strict();

const profilePhotoCreateSchema = z
  .object({
    url: z.string().trim().url().max(2048),
  })
  .strict();

const profilePhotoDeleteParamSchema = z
  .object({
    index: z.coerce.number().int().min(0).max(99),
  })
  .strict();

const matchProfileParamSchema = z
  .object({
    matchId: z.string().trim().min(1).max(128),
  })
  .strict();

const matchPlanCreateSchema = z
  .object({
    planId: z.string().uuid().optional().nullable(),
    updatedAt: z.string().datetime().optional().nullable(),
    activity: z.string().trim().min(1).max(120),
    venue: z.string().trim().min(1).max(160),
    startsAt: z.string().trim().min(1).max(64),
  })
  .strict();

const matchPlanFeedbackSchema = z
  .object({
    followUpInterest: z.enum(['yes', 'maybe', 'no']),
    connection: z.number().int().min(1).max(5),
    logistics: z.number().int().min(1).max(5),
    feltSafe: z.number().int().min(1).max(5),
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .strict();

const matchPlanResponseSchema = z
  .object({
    planId: z.string().uuid().optional().nullable(),
    updatedAt: z.string().datetime().optional().nullable(),
    intent: z.enum([
      'confirm_interest',
      'need_different_time',
      'need_more_chat_first',
      'not_interested_in_this_plan',
      'ask_concierge_for_help',
    ]),
  })
  .strict();

const dashboardJourneyExperimentExposureSchema = z
  .object({
    key: z.enum([
      'warm_intro_guidance_v1',
      'conversation_reengagement_v1',
      'proposal_assist_v1',
    ]),
    surface: z.enum([
      'dashboard_overview_warm_intro',
      'dashboard_matches_warm_intro',
      'dashboard_messages_warm_intro',
      'dashboard_overview_conversation_momentum',
      'dashboard_matches_conversation_momentum',
      'dashboard_messages_conversation_momentum',
      'dashboard_overview_plan_readiness',
      'dashboard_matches_plan_readiness',
      'dashboard_messages_plan_readiness',
    ]),
    matchId: z.string().trim().min(1).max(128),
  })
  .strict();

function hasReengagedConversation(params: {
  matchStatus: string | null;
  viewerMessageCount: number;
  otherMessageCount: number;
  lastMessageAt: Date | null;
}) {
  if ((params.matchStatus ?? '').toLowerCase() !== 'chat_open') {
    return false;
  }
  if (params.viewerMessageCount < 1 || params.otherMessageCount < 1) {
    return false;
  }
  if (params.viewerMessageCount + params.otherMessageCount < 4) {
    return false;
  }
  if (!params.lastMessageAt) {
    return false;
  }
  const ageMs = Date.now() - params.lastMessageAt.getTime();
  return ageMs <= 4 * 24 * 60 * 60 * 1000;
}

function hasProposalConfirmed(plan: {
  viewerResponse: { status: string } | null;
} | null): boolean {
  return plan?.viewerResponse?.status === 'plan_confirmed';
}

function hasPositiveChemistryFollowThrough(plan: {
  outcomeAlignment?: { status: string } | null;
  nextStepAlignment?: { status: string } | null;
} | null): boolean {
  return (
    plan?.outcomeAlignment?.status === 'mutual_second_date_ready' ||
    plan?.nextStepAlignment?.status === 'ready_for_second_date_proposal'
  );
}

function buildChemistryDashboardOutcomeWrites(params: {
  userId: string;
  matchId: string;
  requestId: string | null;
  chemistryRerank: ChemistryRerankMemberSummary | null;
  chatOpenedAt?: string | null;
  messageCount?: number | null;
  plan?: {
    id: string;
    status: string;
    outcomeAlignment?: { status: string } | null;
    nextStepAlignment?: { status: string } | null;
    viewerResponse: { status: string } | null;
  } | null;
  includeMatchOpened?: boolean;
}): Array<Promise<unknown>> {
  if (!params.chemistryRerank?.applied) {
    return [];
  }

  const outcomeWrites: Array<Promise<unknown>> = [];
  if (params.includeMatchOpened) {
    outcomeWrites.push(
      recordJourneyExperimentOutcome({
        key: CHEMISTRY_RERANK_EXPERIMENT_KEY,
        userId: params.userId,
        type: 'chemistry_rerank.match_opened',
        dedupeKey: `match:${params.matchId}:opened`,
        meta: { matchId: params.matchId },
        requestId: params.requestId,
      }),
    );
  }
  if (params.chatOpenedAt || (params.messageCount ?? 0) > 0) {
    outcomeWrites.push(
      recordJourneyExperimentOutcome({
        key: CHEMISTRY_RERANK_EXPERIMENT_KEY,
        userId: params.userId,
        type: 'chemistry_rerank.chat_started',
        dedupeKey: `match:${params.matchId}:chat_started`,
        meta: { matchId: params.matchId },
        requestId: params.requestId,
      }),
    );
  }
  if (params.plan) {
    outcomeWrites.push(
      recordJourneyExperimentOutcome({
        key: CHEMISTRY_RERANK_EXPERIMENT_KEY,
        userId: params.userId,
        type: 'chemistry_rerank.plan_ready',
        dedupeKey: `match:${params.matchId}:plan_ready:${params.plan.id}`,
        meta: {
          matchId: params.matchId,
          planId: params.plan.id,
          planStatus: params.plan.status,
        },
        requestId: params.requestId,
      }),
    );
  }
  if (hasProposalConfirmed(params.plan ?? null)) {
    outcomeWrites.push(
      recordJourneyExperimentOutcome({
        key: CHEMISTRY_RERANK_EXPERIMENT_KEY,
        userId: params.userId,
        type: 'chemistry_rerank.plan_confirmed',
        dedupeKey: `match:${params.matchId}:plan_confirmed:${params.plan?.id ?? 'unknown'}`,
        meta: {
          matchId: params.matchId,
          planId: params.plan?.id ?? null,
        },
        requestId: params.requestId,
      }),
    );
  }
  if (hasPositiveChemistryFollowThrough(params.plan ?? null)) {
    outcomeWrites.push(
      recordJourneyExperimentOutcome({
        key: CHEMISTRY_RERANK_EXPERIMENT_KEY,
        userId: params.userId,
        type: 'chemistry_rerank.follow_through_positive',
        dedupeKey: `match:${params.matchId}:follow_through_positive:${params.plan?.id ?? 'unknown'}`,
        meta: {
          matchId: params.matchId,
          planId: params.plan?.id ?? null,
          outcomeAlignmentStatus: params.plan?.outcomeAlignment?.status ?? null,
          nextStepStatus: params.plan?.nextStepAlignment?.status ?? null,
        },
        requestId: params.requestId,
      }),
    );
  }

  return outcomeWrites;
}

const matchDateDaySignalSchema = z
  .object({
    kind: z.enum(['still_on', 'running_late', 'need_new_time', 'help_me', 'report_no_show']),
  })
  .strict();

const matchOutcomeResolutionSchema = z
  .object({
    intent: z.enum([
      'happened_and_interested',
      'happened_not_sure',
      'happened_not_continuing',
      'did_not_happen_need_recovery',
      'did_not_happen_not_continuing',
      'need_concierge_help',
      'felt_unsafe',
    ]),
  })
  .strict();

const matchNextStepSchema = z
  .object({
    intent: z.enum([
      'help_me_plan_second_date',
      'i_want_more_chat_first',
      'not_ready_yet',
      'help_me_close_kindly',
      'i_need_concierge_help',
    ]),
  })
  .strict();

const warmIntroResponseSchema = z
  .object({
    intent: z.enum(['interested', 'need_help', 'not_now', 'pass']),
  })
  .strict();

const godModeTierSchema = z
  .object({
    tier: z.enum(['FREE_CORE', 'FOUNDING', 'MEMBER']),
  })
  .strict();

const chemistryModuleSchema = z
  .object({
    visualAttraction: z.boolean(),
    styleTrendFit: z.boolean(),
    premiumPolishCues: z.boolean(),
    bodyPresentation: z.boolean(),
  })
  .strict();

const chemistrySessionCreateSchema = z
  .object({
    selectedPhotoIds: z.array(z.string().trim().min(1).max(128)).min(1).max(12),
    modules: chemistryModuleSchema,
    bodyPresentationConfirmed: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!Object.values(value.modules).some(Boolean)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['modules'],
        message: 'Choose at least one Chemistry module.',
      });
    }
    if (value.modules.bodyPresentation && value.bodyPresentationConfirmed !== true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bodyPresentationConfirmed'],
        message: 'Body presentation requires separate consent.',
      });
    }
  });

const profilePhotoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
}).single('file');
const handleProfilePhotoUpload = (req: any, res: any, next: any) => {
  profilePhotoUpload(req, res, (err: unknown) => {
    if (!err) {
      return next();
    }
    if ((err as { name?: string }).name === 'MulterError') {
      const code = (err as { code?: string }).code ?? 'upload_error';
      const message =
        code === 'LIMIT_FILE_SIZE' ? 'Photo file is too large.' : 'Could not upload that photo.';
      return next(
        new AppError(413, 'photo_upload_error', message, {
          reason: code.toLowerCase(),
        }),
      );
    }
    return next(err);
  });
};

type TierLabel = 'FREE_CORE' | 'FOUNDING' | 'MEMBER';
type DemoSeedMatch = {
  matchId: string;
  partnerId: string;
  partnerName: string;
  messageCount: number;
};



type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as JsonRecord;
}

function asString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}


function serializeChemistryStateForDashboard(state: Awaited<ReturnType<typeof getChemistryState>>) {
  return {
    enabled: state.enabled,
    v2Enabled: chemistryV2Enabled(),
    status: state.status,
    updatedAt: state.updatedAt,
    photoCount: state.photoCount,
    maxPhotos: state.maxPhotos,
    consentAt: state.consentAt,
    hasInsights: state.hasInsights,
    consentVersion: state.consentVersion,
    modules: state.modules,
    selectedPhotoIds: state.selectedPhotoIds,
    bodyConsentAt: state.bodyConsentAt,
    insightsVersion: state.insightsVersion,
  };
}


function normalizeProfilePhotoUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.length) return null;
  const key = normalizeProfilePhotoStorageKey(trimmed);
  if (key) {
    return key;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function asProfilePhotos(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const photos: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      continue;
    }
    const normalized = normalizeProfilePhotoUrl(item);
    if (!normalized) {
      continue;
    }
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    photos.push(normalized);
  }
  return photos;
}

// Serialize gallery read/replace operations with intake submission and account deletion.
async function updateProfilePhotos(
  userId: string,
  mutate: (photos: string[], tx: Prisma.TransactionClient) => Promise<string[]>,
  afterPersist?: (tx: Prisma.TransactionClient) => Promise<unknown>,
  beforeCleanup?: (photos: string[]) => Promise<void>,
): Promise<string[]> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
    const profile = await tx.profile.findUnique({ where: { userId }, select: { photos: true } });
    if (!profile) throw new AppError(404, 'profile_not_found');
    const current = asProfilePhotos(profile.photos);
    // Validate the rendered selection before any journal or selected-photo deletion.
    if (beforeCleanup) await beforeCleanup(current);
    // A prior PUT may have succeeded even if its transaction/response failed.
    // The durable journal remains until either a committed reference or deletion is proven.
    const pending = await tx.profilePhotoUpload.findMany({
      where: { userId, OR: [{ cleanupRequired: true }, { createdAt: { lt: new Date(Date.now() - 15 * 60_000) } }] },
    });
    for (const upload of pending) {
      if (!current.includes(upload.storageKey)) {
        try {
          await deleteProfilePhoto(userId, upload.storageKey);
        } catch {
          await tx.profilePhotoUpload.updateMany({
            where: { storageKey: upload.storageKey, userId }, data: { cleanupRequired: true },
          });
          console.error('[profile-photo] journal cleanup requires retry');
          continue;
        }
      }
      await tx.profilePhotoUpload.delete({ where: { storageKey: upload.storageKey } });
    }
    const next = await mutate(current, tx);
    if (JSON.stringify(next) !== JSON.stringify(profile.photos)) {
      await tx.profile.update({ where: { userId }, data: { photos: next as any } });
    }
    if (afterPersist) await afterPersist(tx);
    return next;
  }, { timeout: 60_000 });
}

type ProfilePhotoEntry = { id: string; url: string; references: string[] };

// Keep response ordering and deletion indices tied to the same logical photos.
async function resolveProfilePhotoEntries(
  photos: string[],
  origin: string | null,
  ignoreResolutionErrors = false,
): Promise<ProfilePhotoEntry[]> {
  const resolved = await Promise.all(photos.map(async (photo) => {
    try {
      const displayUrl = await resolveProfilePhotoDisplayUrl(photo);
      return { photo, url: displayUrl?.trim() ? ensureRenderablePhotoUrl(displayUrl, origin) : null };
    } catch (error) {
      if (!ignoreResolutionErrors) throw error;
      return { photo, url: null };
    }
  }));
  const address = (url: string) => {
    const parsed = new URL(url, origin ?? 'https://profile-photo.invalid');
    return `${parsed.origin}${parsed.pathname}`;
  };
  const ownedAddresses = new Set(resolved
    .filter(({ photo, url }) => url && normalizeProfilePhotoStorageKey(photo))
    .map(({ url }) => address(url!)));
  const entries = new Map<string, ProfilePhotoEntry>();
  for (const { photo, url } of resolved) {
    if (!url) continue;
    const key = ownedAddresses.has(address(url)) ? `owned:${address(url)}` : url;
    const entry = entries.get(key);
    if (entry) {
      entry.references.push(photo);
      // Prefer a freshly resolved owned URL over a stored, expired signature.
      if (normalizeProfilePhotoStorageKey(photo)) entry.url = url;
    } else {
      entries.set(key, { id: '', url, references: [photo] });
    }
  }
  return [...entries.values()].map((entry) => {
    const ownedKey = entry.references.map(normalizeProfilePhotoStorageKey).find(Boolean);
    const canonical = ownedKey ?? entry.references[0];
    return { ...entry, id: createHash('sha256').update(canonical).digest('hex') };
  });
}

function assertProfilePhotoCapacity(photoCount: number, photoLimit: number, tierLabel: string) {
  if (photoCount >= photoLimit) {
    throw new AppError(403, 'photo_limit_reached',
      `This plan allows up to ${photoLimit} profile photos.`, {
        reason: 'photo_limit_reached', tier: tierLabel, limit: photoLimit, currentCount: photoCount,
      });
  }
}

function resolveRequestOrigin(req: Request): string | null {
  const forwardedHost = req.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.get('host')?.trim();
  if (!host) {
    return null;
  }
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol = forwardedProto || req.protocol || 'https';
  return `${protocol}://${host}`;
}

function resolveChemistryDeepLinkBase(): string {
  const configured = (process.env.CHEMISTRY_MOBILE_DEEP_LINK ?? 'verami://chemistry-scan').trim();
  return configured.length ? configured : 'verami://chemistry-scan';
}

function buildChemistryScanLinks(
  req: Request,
  token: string,
): {
  mobileDeepLink: string;
  mobileWebLink: string;
} {
  const origin = resolveRequestOrigin(req) ?? 'https://intake.verami.app';
  const apiOrigin = resolveRequestOrigin(req) ?? origin;
  const mobileDeepLinkBase = resolveChemistryDeepLinkBase().replace(/\?$/, '');
  const separator = mobileDeepLinkBase.includes('?') ? '&' : '?';
  const mobileDeepLink = `${mobileDeepLinkBase}${separator}token=${encodeURIComponent(token)}`;
  const mobileWebBase = (
    process.env.CHEMISTRY_MOBILE_WEB_LINK ?? `${origin}/mobile/chemistry-scan`
  ).replace(/\/+$/, '');
  let mobileWebLink = `${mobileWebBase}?token=${encodeURIComponent(token)}`;
  try {
    const linkUrl = new URL(mobileWebBase);
    linkUrl.searchParams.set('token', token);
    linkUrl.searchParams.set('open', mobileDeepLink);
    linkUrl.searchParams.set('api', apiOrigin);
    mobileWebLink = linkUrl.toString();
  } catch {
    // Keep a safe fallback even if CHEMISTRY_MOBILE_WEB_LINK is malformed.
    mobileWebLink = `${mobileWebBase}?token=${encodeURIComponent(token)}&open=${encodeURIComponent(mobileDeepLink)}&api=${encodeURIComponent(apiOrigin)}`;
  }
  return {
    mobileDeepLink,
    mobileWebLink,
  };
}

function normalizePhotoPath(key: string): string {
  const relative = key
    .replace(PROFILE_PHOTO_KEY_PREFIX, '')
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${PROFILE_PHOTO_LOCAL_PUBLIC_PREFIX}/${relative}`;
}

function ensureRenderablePhotoUrl(value: string, requestOrigin: string | null): string {
  const trimmed = value.trim();
  if (!trimmed.length) {
    return trimmed;
  }
  if (/^(https?:|data:|blob:)/i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }

  let pathValue = trimmed.startsWith('/') ? trimmed : null;
  const key = normalizeProfilePhotoStorageKey(trimmed);
  if (key) {
    pathValue = normalizePhotoPath(key);
  }

  if (pathValue?.startsWith('/') && requestOrigin) {
    return `${requestOrigin}${pathValue}`;
  }
  return pathValue ?? trimmed;
}

async function resolvePhotoUrlsForResponse(
  values: string[],
  requestOrigin: string | null,
): Promise<string[]> {
  return (await resolveProfilePhotoEntries(values, requestOrigin, true)).map((entry) => entry.url);
}

async function resolveChemistryPhotoOptionsForResponse(
  photos: Array<{ id: string; sourceValue: string }>,
  requestOrigin: string | null,
): Promise<Array<{ id: string; url: string }>> {
  const resolved = await Promise.all(
    photos.map(async (photo) => {
      try {
        const displayUrl = await resolveProfilePhotoDisplayUrl(photo.sourceValue);
        if (!displayUrl || !displayUrl.trim().length) {
          return null;
        }
        return {
          id: photo.id,
          url: ensureRenderablePhotoUrl(displayUrl, requestOrigin),
        };
      } catch {
        return null;
      }
    }),
  );

  return resolved.filter((photo): photo is { id: string; url: string } => Boolean(photo));
}

async function filterStoredPhotoKeysByResolvable(values: string[]): Promise<string[]> {
  if (!values.length) {
    return [];
  }
  const resolved = await Promise.all(
    values.map(async (value) => {
      const displayUrl = await resolveProfilePhotoDisplayUrl(value);
      if (!displayUrl || !displayUrl.trim().length) {
        return null;
      }
      return value;
    }),
  );

  const seen = new Set<string>();
  const filtered: string[] = [];
  for (const entry of resolved) {
    if (!entry || !entry.trim().length || seen.has(entry)) {
      continue;
    }
    seen.add(entry);
    filtered.push(entry);
  }
  return filtered;
}

function deriveDisplayName(
  profileName: string | null | undefined,
  email: string | null | undefined,
): string {
  if (typeof profileName === 'string' && profileName.trim().length > 0) {
    return profileName.trim();
  }
  if (typeof email === 'string') {
    const localPart = email.split('@', 1)[0]?.trim();
    if (localPart && localPart.length > 0) {
      return localPart;
    }
  }
  return 'Member';
}

function demoEmailFor(userId: string, slot: number): string {
  const suffix = userId.replace(/-/g, '').slice(0, 12);
  return `demo.match.${slot}.${suffix}@verami.test`;
}

function demoProfile(slot: number): {
  displayName: string;
  bio: string;
  values: string[];
  interests: string[];
} {
  if (slot === 1) {
    return {
      displayName: 'Ari',
      bio: 'I like clear communication, playful energy, and intentional dating.',
      values: ['Playfulness', 'Reliability', 'Growth'],
      interests: ['Live music', 'Cooking', 'Weekend trips'],
    };
  }
  if (slot === 2) {
    return {
      displayName: 'Jordan',
      bio: 'Looking for a steady relationship with kindness, curiosity, and follow-through.',
      values: ['Kindness', 'Consistency', 'Adventure'],
      interests: ['Coffee walks', 'Museums', 'Fitness'],
    };
  }
  return {
    displayName: 'Taylor',
    bio: 'Big on respect, shared effort, and building something real.',
    values: ['Respect', 'Honesty', 'Humor'],
    interests: ['Brunch', 'Hiking', 'Comedy shows'],
  };
}

function demoPhotoSet(slot: number): string[] {
  const seeds =
    slot === 1
      ? ['verami-demo-ari-1', 'verami-demo-ari-2', 'verami-demo-ari-3']
      : slot === 2
        ? ['verami-demo-jordan-1', 'verami-demo-jordan-2', 'verami-demo-jordan-3']
        : ['verami-demo-taylor-1', 'verami-demo-taylor-2', 'verami-demo-taylor-3'];
  return seeds.map((seed) => `https://picsum.photos/seed/${encodeURIComponent(seed)}/720/960`);
}

function estimateAdultBirthdate(offsetYears: number): Date {
  const now = new Date();
  const year = now.getUTCFullYear() - (28 + offsetYears);
  return new Date(Date.UTC(year, 0, 1));
}

async function seedDemoMatchesForUser(userId: string): Promise<DemoSeedMatch[]> {
  const now = new Date();
  const actor = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      profile: {
        select: {
          displayName: true,
          birthdate: true,
          bio: true,
          photos: true,
        },
      },
    },
  });
  if (!actor || !actor.profile) {
    throw new AppError(
      404,
      'profile_not_found',
      'Complete your profile before seeding demo matches.',
    );
  }

  const seededMatches: DemoSeedMatch[] = [];
  for (const slot of [1, 2, 3] as const) {
    const seed = demoProfile(slot);
    const email = demoEmailFor(userId, slot);

    const demoUser = await prisma.user.upsert({
      where: { email },
      create: {
        email,
        verified: true,
        verifiedAt: now,
        intakeComplete: true,
        phoneVerified: true,
        phoneVerifiedAt: now,
        selfieStatus: 'approved',
        selfieUploadedAt: now,
        launchMode: 'IN_PILOT',
        launchCheckedAt: now,
        planStatus: 'inactive',
      },
      update: {
        verified: true,
        verifiedAt: now,
        intakeComplete: true,
        phoneVerified: true,
        phoneVerifiedAt: now,
        selfieStatus: 'approved',
        selfieUploadedAt: now,
        launchMode: 'IN_PILOT',
        launchCheckedAt: now,
      },
      select: { id: true },
    });

    await prisma.profile.upsert({
      where: { userId: demoUser.id },
      create: {
        userId: demoUser.id,
        displayName: seed.displayName,
        birthdate: estimateAdultBirthdate(slot),
        bio: seed.bio,
        photos: demoPhotoSet(slot) as any,
        consentMatchmaking: true,
        consentVerification: true,
      },
      update: {
        displayName: seed.displayName,
        birthdate: estimateAdultBirthdate(slot),
        bio: seed.bio,
        photos: demoPhotoSet(slot) as any,
        consentMatchmaking: true,
        consentVerification: true,
      },
    });

    await prisma.valuesMap.upsert({
      where: { userId: demoUser.id },
      create: {
        userId: demoUser.id,
        map: {
          city: 'Dallas',
          state: 'TX',
          relationship_intent: 'long_term',
          values: seed.values,
          interests: seed.interests,
          dealbreakers: { must_not: [] },
          politics_consent: false,
        } as any,
      },
      update: {
        map: {
          city: 'Dallas',
          state: 'TX',
          relationship_intent: 'long_term',
          values: seed.values,
          interests: seed.interests,
          dealbreakers: { must_not: [] },
          politics_consent: false,
        } as any,
      },
    });

    let match = await prisma.match.findFirst({
      where: {
        OR: [
          { a: userId, b: demoUser.id },
          { a: demoUser.id, b: userId },
        ],
      },
      select: { id: true },
    });

    if (!match) {
      match = await prisma.match.create({
        data: {
          a: userId,
          b: demoUser.id,
          status: 'chat_open',
          aChatConfirmedAt: now,
          bChatConfirmedAt: now,
          chatOpenedAt: now,
          closesAt: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000),
        },
        select: { id: true },
      });
    } else {
      await prisma.match.update({
        where: { id: match.id },
        data: {
          status: 'chat_open',
          aChatConfirmedAt: now,
          bChatConfirmedAt: now,
          chatOpenedAt: now,
          closesAt: new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000),
        },
      });
    }

    const existingCount = await prisma.matchMessage.count({
      where: { matchId: match.id },
    });
    if (existingCount === 0) {
      const firstCreatedAt = new Date(now.getTime() - (slot * 6 + 4) * 60 * 1000);
      const secondCreatedAt = new Date(now.getTime() - (slot * 6 + 2) * 60 * 1000);
      await prisma.matchMessage.create({
        data: {
          matchId: match.id,
          senderId: demoUser.id,
          body:
            slot === 1
              ? 'Hey! Would love to chat and see if we click.'
              : 'Hi, your profile stood out to me.',
          createdAt: firstCreatedAt,
        },
      });
      await prisma.matchMessage.create({
        data: {
          matchId: match.id,
          senderId: userId,
          body: 'Great to meet you here. I’m open to planning something this week.',
          createdAt: secondCreatedAt,
        },
      });
    }

    const messageCount = await prisma.matchMessage.count({ where: { matchId: match.id } });
    seededMatches.push({
      matchId: match.id,
      partnerId: demoUser.id,
      partnerName: seed.displayName,
      messageCount,
    });
  }

  return seededMatches;
}

function computeProfileReadiness(params: {
  displayName: string | null;
  hasBio: boolean;
  hasLocation: boolean;
  hasIntent: boolean;
  hasInterestsOrValues: boolean;
  hasAgePrefs: boolean;
  phoneVerified: boolean;
  selfieApproved: boolean;
}): number {
  let score = 0;
  if (params.displayName) score += 20;
  if (params.hasBio) score += 10;
  if (params.hasLocation) score += 15;
  if (params.hasIntent) score += 15;
  if (params.hasInterestsOrValues) score += 10;
  if (params.hasAgePrefs) score += 10;
  if (params.phoneVerified) score += 10;
  if (params.selfieApproved) score += 10;
  return Math.min(100, score);
}

function normalizeSelfieStatus(value: string | null | undefined): string {
  const normalized = (value ?? '').trim().toLowerCase();
  if (!normalized.length) {
    return 'none';
  }
  return normalized;
}

function formatTierLabel(
  tier: 'FREE' | 'FOUNDING_VERIFIED' | 'VERIFIED',
): 'FREE_CORE' | 'FOUNDING' | 'MEMBER' {
  if (tier === 'FOUNDING_VERIFIED') {
    return 'FOUNDING';
  }
  if (tier === 'VERIFIED') {
    return 'MEMBER';
  }
  return 'FREE_CORE';
}

function buildGodModeTierPatch(tier: 'FREE_CORE' | 'FOUNDING' | 'MEMBER') {
  const farFuture = new Date();
  farFuture.setFullYear(farFuture.getFullYear() + 10);
  if (tier === 'FREE_CORE') {
    return {
      planStatus: 'inactive' as const,
      membershipStatus: 'INACTIVE' as const,
      membershipSource: null,
      membershipActiveUntil: null,
      paypalSubscriptionId: null,
      paypalPayerId: null,
    };
  }
  if (tier === 'FOUNDING') {
    return {
      planStatus: 'active_paid' as const,
      membershipStatus: 'ACTIVE' as const,
      membershipSource: 'FOUNDING' as const,
      membershipActiveUntil: farFuture,
      paypalSubscriptionId: null,
      paypalPayerId: null,
    };
  }
  return {
    planStatus: 'active_paid' as const,
    membershipStatus: 'ACTIVE' as const,
    membershipSource: 'PAYPAL' as const,
    membershipActiveUntil: farFuture,
    paypalSubscriptionId: null,
    paypalPayerId: null,
  };
}

function buildSnapshotSummary(mapValue: JsonRecord) {
  const politicsRaw = asRecord(mapValue.politics);
  const ageMinRaw = mapValue.age_min;
  const ageMaxRaw = mapValue.age_max;
  const ageMin =
    typeof ageMinRaw === 'number' && Number.isFinite(ageMinRaw) ? Math.round(ageMinRaw) : null;
  const ageMax =
    typeof ageMaxRaw === 'number' && Number.isFinite(ageMaxRaw) ? Math.round(ageMaxRaw) : null;
  const distanceRaw = mapValue.distance_km;
  const distanceKm =
    typeof distanceRaw === 'number' && Number.isFinite(distanceRaw)
      ? Math.round(distanceRaw)
      : null;
  const values = asStringArray(mapValue.values).slice(0, 4);
  const interests = asStringArray(mapValue.interests).slice(0, 4);
  const mustNot = asStringArray(asRecord(mapValue.dealbreakers).must_not).slice(0, 4);

  const politicalLeaningRaw = asString(politicsRaw.leaning);
  const politicalImportanceRaw = asString(politicsRaw.importance);
  const politicalOpennessRaw = asString(politicsRaw.openness);

  const politics =
    politicalLeaningRaw || politicalImportanceRaw || politicalOpennessRaw
      ? {
          leaning: politicalLeaningRaw ?? 'prefer_not',
          importance: politicalImportanceRaw ?? 'not_important',
          openness: politicalOpennessRaw ?? 'prefer_not',
        }
      : null;

  return {
    relationshipIntent: asString(mapValue.relationship_intent),
    ageRange: ageMin || ageMax ? { min: ageMin, max: ageMax } : null,
    distanceKm,
    values,
    interests,
    dealbreakers: mustNot,
    politicsConsent: Boolean(mapValue.politics_consent),
    politics,
  };
}

function calculateAgeYears(birthdate: Date | null | undefined): number | null {
  if (!birthdate) {
    return null;
  }
  const now = new Date();
  let years = now.getUTCFullYear() - birthdate.getUTCFullYear();
  const monthDelta = now.getUTCMonth() - birthdate.getUTCMonth();
  if (monthDelta < 0 || (monthDelta === 0 && now.getUTCDate() < birthdate.getUTCDate())) {
    years -= 1;
  }
  if (!Number.isFinite(years) || years < 18 || years > 120) {
    return null;
  }
  return years;
}

function isMissingConversationTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const candidate = error as { code?: unknown; message?: unknown; meta?: JsonRecord };
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const table = typeof candidate.meta?.table === 'string' ? candidate.meta.table.toLowerCase() : '';
  const message = typeof candidate.message === 'string' ? candidate.message.toLowerCase() : '';
  if (
    code === 'P2021' &&
    (table.includes('conversation_threads') || table.includes('conversation_messages'))
  ) {
    return true;
  }
  return (
    (message.includes('conversation_threads') || message.includes('conversation_messages')) &&
    (message.includes('does not exist') || message.includes('not found'))
  );
}

function isMissingKnownTable(error: unknown, tableTokens: string[]): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const candidate = error as { code?: unknown; message?: unknown; meta?: JsonRecord };
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const table = typeof candidate.meta?.table === 'string' ? candidate.meta.table.toLowerCase() : '';
  const message = typeof candidate.message === 'string' ? candidate.message.toLowerCase() : '';
  const hasToken = tableTokens.some((token) => table.includes(token) || message.includes(token));
  if (!hasToken) {
    return false;
  }
  if (code === 'P2021') {
    return true;
  }
  return message.includes('does not exist') || message.includes('not found');
}

function isMissingDateStakeTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ['datestake', 'date_stakes']);
}

function serializeDashboardDateStake(stake: {
  id: string;
  status: string;
  amountCents: number;
  currency: string;
  graceWindowHours: number;
  ruleOutcome: string | null;
  createdAt: Date;
  updatedAt: Date;
  authorizedAt: Date | null;
  releasedAt: Date | null;
  completedAt: Date | null;
}) {
  return {
    id: stake.id,
    status: stake.status,
    amountCents: stake.amountCents,
    currency: stake.currency,
    graceWindowHours: stake.graceWindowHours,
    ruleOutcome: stake.ruleOutcome,
    createdAt: stake.createdAt.toISOString(),
    updatedAt: stake.updatedAt.toISOString(),
    authorizedAt: stake.authorizedAt?.toISOString() ?? null,
    releasedAt: stake.releasedAt?.toISOString() ?? null,
    completedAt: stake.completedAt?.toISOString() ?? null,
  };
}

function isMissingDatePlanTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ['dateplan', 'dates']);
}

function isMissingDatePlanResponseTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ['dateplanresponse', 'date_plan_responses']);
}

function isMissingDatePlanDayOfSignalTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ['dateplandayofsignal', 'date_plan_day_of_signals']);
}

function isMissingDatePlanOutcomeResolutionTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ['dateplanoutcomeresolution', 'date_plan_outcome_resolutions']);
}

function isMissingDatePlanNextStepTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ['dateplannextstepdecision', 'date_plan_next_steps']);
}

function isMissingFeedbackTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ['feedback']);
}

function parseIsoDateInput(value: string): Date | null {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed;
}

function normalizeEntityStatus(value: string | null | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : fallback;
}

function normalizeFeedbackInterest(value: unknown): 'yes' | 'maybe' | 'no' | null {
  const normalized = asString(value)?.toLowerCase();
  if (normalized === 'yes' || normalized === 'maybe' || normalized === 'no') {
    return normalized;
  }
  return null;
}

function normalizeFeedbackScore(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 5) {
    return null;
  }
  return value;
}

function serializeDashboardPlanSummary(
  plan: {
    id: string;
    activity: string | null;
    venue: string | null;
    startsAt: Date | null;
    status: string | null;
    updatedAt: Date;
  },
  feedback:
    | {
        id: string;
        createdAt: Date;
        scores: unknown;
        notes: string | null;
      }
    | null
    | undefined,
  response:
    | {
        userId: string;
        viewedAt: Date | null;
        intent: string | null;
        respondedAt: Date | null;
      }
    | null
    | undefined,
  dayOfSignal:
    | {
        userId: string;
        viewedAt: Date | null;
        kind: string | null;
        signaledAt: Date | null;
      }
    | null
    | undefined,
  outcomes: Array<{
    userId: string;
    viewedAt: Date | null;
    intent: string | null;
    respondedAt: Date | null;
  }>,
  nextSteps: Array<{
    userId: string;
    viewedAt: Date | null;
    intent: string | null;
    respondedAt: Date | null;
  }>,
  viewerId: string,
  participantIds: string[],
  matchStatus: string | null = 'chat_open',
) {
  const outcome = outcomes.find((entry) => entry.userId === viewerId) ?? null;
  const normalizedOutcomes = outcomes.map((entry) => ({
    userId: entry.userId,
    viewedAt: entry.viewedAt,
    intent: normalizeOutcomeResolutionIntent(entry.intent),
    respondedAt: entry.respondedAt,
  }));
  const normalizedNextSteps = nextSteps.map((entry) => ({
    userId: entry.userId,
    viewedAt: entry.viewedAt,
    intent: normalizeNextStepIntent(entry.intent),
    respondedAt: entry.respondedAt,
  }));
  const feedbackScores = asRecord(feedback?.scores);
  const startsAtIso = plan.startsAt?.toISOString() ?? null;
  const startsAtValue = startsAtIso ? new Date(startsAtIso).getTime() : null;
  return {
    id: plan.id,
    status: normalizeEntityStatus(plan.status, 'confirmed'),
    activity: plan.activity ?? null,
    venue: plan.venue ?? null,
    startsAt: startsAtIso,
    updatedAt: plan.updatedAt.toISOString(),
    isPast: typeof startsAtValue === 'number' ? startsAtValue <= Date.now() : false,
    currentUserFeedback: feedback
      ? {
          id: feedback.id,
          submittedAt: feedback.createdAt.toISOString(),
          followUpInterest: normalizeFeedbackInterest(feedbackScores.followUpInterest),
          connection: normalizeFeedbackScore(feedbackScores.connection),
          logistics: normalizeFeedbackScore(feedbackScores.logistics),
          feltSafe: normalizeFeedbackScore(feedbackScores.feltSafe),
          notes: asString(feedback.notes),
        }
      : null,
    viewerResponse: serializePlanResponseState({
      matchStatus,
      hasPlan: true,
      planStatus: plan.status ?? null,
      planStartsAt: plan.startsAt,
      planUpdatedAt: plan.updatedAt,
      feedbackSubmitted: Boolean(feedback),
      response: response
        ? {
            userId: response.userId,
            viewedAt: response.viewedAt,
            intent: normalizePlanResponseIntent(response.intent),
            respondedAt: response.respondedAt,
          }
        : null,
    }),
    viewerDayOf: serializeDateDayViewerState({
      matchStatus,
      hasPlan: true,
      planStatus: plan.status ?? null,
      planStartsAt: plan.startsAt,
      planUpdatedAt: plan.updatedAt,
      feedbackSubmitted: Boolean(feedback),
      signal: dayOfSignal
        ? {
            userId: dayOfSignal.userId,
            viewedAt: dayOfSignal.viewedAt,
            kind: normalizeDateDaySignalKind(dayOfSignal.kind),
            signaledAt: dayOfSignal.signaledAt,
          }
        : null,
    }),
    viewerOutcomeResolution: serializeOutcomeResolutionState({
      matchStatus,
      hasPlan: true,
      planStatus: plan.status ?? null,
      planStartsAt: plan.startsAt,
      planUpdatedAt: plan.updatedAt,
      outcome: outcome
        ? {
            userId: outcome.userId,
            viewedAt: outcome.viewedAt,
            intent: normalizeOutcomeResolutionIntent(outcome.intent),
            respondedAt: outcome.respondedAt,
          }
        : null,
    }),
    outcomeAlignment: buildDashboardOutcomeAlignmentSummary({
      matchStatus,
      hasPlan: true,
      planStatus: plan.status ?? null,
      planStartsAt: plan.startsAt,
      planUpdatedAt: plan.updatedAt,
      participantIds,
      outcomes: normalizedOutcomes,
      viewerId,
    }),
    viewerNextStep: serializeNextStepViewerState({
      matchStatus,
      hasPlan: true,
      planStatus: plan.status ?? null,
      planStartsAt: plan.startsAt,
      planUpdatedAt: plan.updatedAt,
      participantIds,
      outcomes: normalizedOutcomes,
      nextSteps: normalizedNextSteps,
      viewerId,
    }),
    nextStepAlignment: buildDashboardNextStepSummary({
      matchStatus,
      hasPlan: true,
      planStatus: plan.status ?? null,
      planStartsAt: plan.startsAt,
      planUpdatedAt: plan.updatedAt,
      participantIds,
      outcomes: normalizedOutcomes,
      nextSteps: normalizedNextSteps,
      viewerId,
    }),
  };
}

async function loadLatestDashboardDateStakes(matchIds: string[]) {
  const latestByMatch = new Map<string, ReturnType<typeof serializeDashboardDateStake>>();
  if (!matchIds.length) {
    return latestByMatch;
  }

  const stakes = await prisma.dateStake.findMany({
    where: {
      matchId: { in: matchIds },
    },
    orderBy: [{ createdAt: 'desc' }, { updatedAt: 'desc' }],
    select: {
      id: true,
      matchId: true,
      status: true,
      amountCents: true,
      currency: true,
      graceWindowHours: true,
      ruleOutcome: true,
      createdAt: true,
      updatedAt: true,
      authorizedAt: true,
      releasedAt: true,
      completedAt: true,
    },
  });

  for (const stake of stakes) {
    if (!latestByMatch.has(stake.matchId)) {
      latestByMatch.set(stake.matchId, serializeDashboardDateStake(stake));
    }
  }

  return latestByMatch;
}

async function loadLatestDashboardPlans(
  matches: Array<{
    id: string;
    status: string | null;
    a?: string | null;
    b?: string | null;
  }>,
  userId: string,
) {
  const latestByMatch = new Map<string, ReturnType<typeof serializeDashboardPlanSummary>>();
  if (!matches.length) {
    return latestByMatch;
  }
  const matchIds = matches.map((match) => match.id);
  const matchStatusById = new Map(matches.map((match) => [match.id, match.status] as const));
  const participantIdsByMatchId = new Map(
    matches.map(
      (match) =>
        [match.id, [match.a, match.b].filter((value): value is string => Boolean(value))] as const,
    ),
  );
  const missingParticipantMatchIds = matches
    .filter((match) => !participantIdsByMatchId.get(match.id)?.length)
    .map((match) => match.id);
  if (missingParticipantMatchIds.length > 0) {
    const participantRows = await prisma.match.findMany({
      where: {
        id: { in: missingParticipantMatchIds },
      },
      select: {
        id: true,
        a: true,
        b: true,
      },
    });
    for (const row of participantRows) {
      participantIdsByMatchId.set(
        row.id,
        [row.a, row.b].filter((value): value is string => Boolean(value)),
      );
    }
  }

  const plans = await prisma.datePlan.findMany({
    where: {
      matchId: { in: matchIds },
    },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      matchId: true,
      activity: true,
      venue: true,
      startsAt: true,
      status: true,
      updatedAt: true,
    },
  });

  const latestPlanByMatch = new Map<
    string,
    {
      id: string;
      matchId: string | null;
      activity: string | null;
      venue: string | null;
      startsAt: Date | null;
      status: string | null;
      updatedAt: Date;
    }
  >();
  for (const plan of plans) {
    if (plan.matchId && !latestPlanByMatch.has(plan.matchId)) {
      latestPlanByMatch.set(plan.matchId, plan);
    }
  }

  const feedbackByDateId = new Map<
    string,
    {
      id: string;
      dateId: string | null;
      createdAt: Date;
      scores: unknown;
      notes: string | null;
    }
  >();
  const responseByDateId = new Map<
    string,
    {
      id: string;
      planId: string;
      userId: string;
      viewedAt: Date | null;
      intent: string | null;
      respondedAt: Date | null;
    }
  >();
  const dayOfSignalByDateId = new Map<
    string,
    {
      id: string;
      planId: string;
      userId: string;
      viewedAt: Date | null;
      kind: string | null;
      signaledAt: Date | null;
    }
  >();
  const outcomesByDateId = new Map<
    string,
    Array<{
      id: string;
      planId: string;
      userId: string;
      viewedAt: Date | null;
      intent: string | null;
      respondedAt: Date | null;
    }>
  >();
  const nextStepsByDateId = new Map<
    string,
    Array<{
      id: string;
      planId: string;
      userId: string;
      viewedAt: Date | null;
      intent: string | null;
      respondedAt: Date | null;
    }>
  >();

  const dateIds = [...latestPlanByMatch.values()].map((plan) => plan.id);
  if (dateIds.length) {
    const feedbackEntries = await prisma.feedback.findMany({
      where: {
        dateId: { in: dateIds },
        fromUser: userId,
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        dateId: true,
        createdAt: true,
        scores: true,
        notes: true,
      },
    });

    for (const feedback of feedbackEntries) {
      if (feedback.dateId && !feedbackByDateId.has(feedback.dateId)) {
        feedbackByDateId.set(feedback.dateId, feedback);
      }
    }

    const responseEntries = await prisma.datePlanResponse.findMany({
      where: {
        planId: { in: dateIds },
        userId,
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        planId: true,
        userId: true,
        viewedAt: true,
        intent: true,
        respondedAt: true,
      },
    });

    for (const response of responseEntries) {
      if (!responseByDateId.has(response.planId)) {
        responseByDateId.set(response.planId, {
          ...response,
          intent: response.intent ?? null,
        });
      }
    }

    const dayOfSignalEntries = await prisma.datePlanDayOfSignal.findMany({
      where: {
        planId: { in: dateIds },
        userId,
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        planId: true,
        userId: true,
        viewedAt: true,
        kind: true,
        signaledAt: true,
      },
    });

    for (const signal of dayOfSignalEntries) {
      if (!dayOfSignalByDateId.has(signal.planId)) {
        dayOfSignalByDateId.set(signal.planId, {
          ...signal,
          kind: signal.kind ?? null,
        });
      }
    }

    const outcomeEntries = await prisma.datePlanOutcomeResolution.findMany({
      where: {
        planId: { in: dateIds },
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        planId: true,
        userId: true,
        viewedAt: true,
        intent: true,
        respondedAt: true,
      },
    });

    for (const outcome of outcomeEntries) {
      const existing = outcomesByDateId.get(outcome.planId) ?? [];
      if (!existing.some((entry) => entry.userId === outcome.userId)) {
        outcomesByDateId.set(outcome.planId, [
          ...existing,
          {
            ...outcome,
            intent: outcome.intent ?? null,
          },
        ]);
      }
    }

    const nextStepEntries = await prisma.datePlanNextStepDecision.findMany({
      where: {
        planId: { in: dateIds },
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        planId: true,
        userId: true,
        viewedAt: true,
        intent: true,
        respondedAt: true,
      },
    });

    for (const nextStep of nextStepEntries) {
      const existing = nextStepsByDateId.get(nextStep.planId) ?? [];
      if (!existing.some((entry) => entry.userId === nextStep.userId)) {
        nextStepsByDateId.set(nextStep.planId, [
          ...existing,
          {
            ...nextStep,
            intent: nextStep.intent ?? null,
          },
        ]);
      }
    }
  }

  for (const [matchId, plan] of latestPlanByMatch.entries()) {
    latestByMatch.set(
      matchId,
      serializeDashboardPlanSummary(
        plan,
        feedbackByDateId.get(plan.id),
        responseByDateId.get(plan.id),
        dayOfSignalByDateId.get(plan.id),
        outcomesByDateId.get(plan.id) ?? [],
        nextStepsByDateId.get(plan.id) ?? [],
        userId,
        participantIdsByMatchId.get(matchId) ?? [],
        matchStatusById.get(matchId) ?? 'chat_open',
      ),
    );
  }

  return latestByMatch;
}

async function loadLatestPlanRecordForMatch(matchId: string) {
  return prisma.datePlan.findFirst({
    where: { matchId },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      matchId: true,
      activity: true,
      venue: true,
      startsAt: true,
      status: true,
      updatedAt: true,
    },
  });
}

async function loadLatestPlanFeedbackForUser(planId: string, userId: string) {
  return prisma.feedback.findFirst({
    where: {
      dateId: planId,
      fromUser: userId,
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      createdAt: true,
      scores: true,
      notes: true,
    },
  });
}

async function loadLatestPlanResponseForUser(planId: string, userId: string) {
  return prisma.datePlanResponse.findFirst({
    where: {
      planId,
      userId,
    },
    orderBy: { updatedAt: 'desc' },
    select: {
      userId: true,
      viewedAt: true,
      intent: true,
      respondedAt: true,
    },
  });
}

async function loadLatestPlanDayOfSignalForUser(planId: string, userId: string) {
  return prisma.datePlanDayOfSignal.findFirst({
    where: {
      planId,
      userId,
    },
    orderBy: { updatedAt: 'desc' },
    select: {
      userId: true,
      viewedAt: true,
      kind: true,
      signaledAt: true,
    },
  });
}

async function loadLatestPlanOutcomeResolutionForUser(planId: string, userId: string) {
  return prisma.datePlanOutcomeResolution.findFirst({
    where: {
      planId,
      userId,
    },
    orderBy: { updatedAt: 'desc' },
    select: {
      userId: true,
      viewedAt: true,
      intent: true,
      respondedAt: true,
    },
  });
}

async function loadLatestPlanOutcomes(planId: string) {
  return prisma.datePlanOutcomeResolution.findMany({
    where: {
      planId,
    },
    orderBy: { updatedAt: 'desc' },
    select: {
      userId: true,
      viewedAt: true,
      intent: true,
      respondedAt: true,
    },
  });
}

async function loadLatestPlanNextSteps(planId: string) {
  return prisma.datePlanNextStepDecision.findMany({
    where: {
      planId,
    },
    orderBy: { updatedAt: 'desc' },
    select: {
      userId: true,
      viewedAt: true,
      intent: true,
      respondedAt: true,
    },
  });
}

async function loadMatchParticipantIds(matchId: string) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: {
      a: true,
      b: true,
    },
  });

  if (!match) {
    return [];
  }

  return [match.a, match.b].filter((value): value is string => Boolean(value));
}

async function serializeLatestPlanForUser(params: {
  matchId: string;
  userId: string;
  matchStatus: string | null;
  participantIds?: string[];
}) {
  const latestPlan = await loadLatestPlanRecordForMatch(params.matchId);
  if (!latestPlan) {
    return null;
  }

  const [feedback, response, dayOfSignal, outcomes, nextSteps, participantIds] = await Promise.all([
    loadLatestPlanFeedbackForUser(latestPlan.id, params.userId),
    loadLatestPlanResponseForUser(latestPlan.id, params.userId),
    loadLatestPlanDayOfSignalForUser(latestPlan.id, params.userId),
    loadLatestPlanOutcomes(latestPlan.id),
    loadLatestPlanNextSteps(latestPlan.id),
    params.participantIds?.length
      ? Promise.resolve(params.participantIds)
      : loadMatchParticipantIds(params.matchId),
  ]);

  return serializeDashboardPlanSummary(
    latestPlan,
    feedback,
    response,
    dayOfSignal,
    outcomes,
    nextSteps,
    params.userId,
    participantIds,
    params.matchStatus,
  );
}

const PLAN_RESPONSE_MATCH_EVENT_TYPES = {
  submitted: 'plan.response_submitted',
  viewed: 'plan.response_viewed',
  helpRequested: 'plan.response_help_requested',
  needsNewTime: 'plan.response_needs_new_time',
  notReady: 'plan.response_not_ready',
  reconfirmRequested: 'plan.reconfirm_requested',
} as const;

const PLAN_DAY_OF_MATCH_EVENT_TYPES = {
  viewed: 'plan.day_of_viewed',
  stillOn: 'plan.day_of_still_on',
  runningLate: 'plan.day_of_running_late',
  needsNewTime: 'plan.day_of_needs_new_time',
  helpRequested: 'plan.day_of_help_requested',
  noShowReported: 'plan.day_of_no_show_reported',
} as const;

const PLAN_OUTCOME_MATCH_EVENT_TYPES = {
  viewed: 'plan.outcome_viewed',
  submitted: 'plan.outcome_submitted',
  secondDateInterested: 'plan.outcome_second_date_interested',
  notSureYet: 'plan.outcome_not_sure_yet',
  gracefulClose: 'plan.outcome_graceful_close',
  recoveryRequested: 'plan.outcome_recovery_requested',
  helpRequested: 'plan.outcome_help_requested',
  safetyFlagged: 'plan.outcome_safety_flagged',
} as const;

const PLAN_NEXT_STEP_MATCH_EVENT_TYPES = {
  viewed: 'next_step.viewed',
  submitted: 'next_step.intent_submitted',
  secondDateHelpRequested: 'next_step.second_date_help_requested',
  keepLightSelected: 'next_step.keep_light_selected',
  moreTimeSelected: 'next_step.more_time_selected',
  closureHelpRequested: 'next_step.closure_help_requested',
  conciergeHelpRequested: 'next_step.concierge_help_requested',
} as const;

function isDateDaySignalWindowOpen(
  state: ReturnType<typeof serializeDateDayViewerState> | null,
): boolean {
  if (!state) {
    return false;
  }
  return state.status !== 'plan_upcoming' && state.status !== 'post_plan_reflection_ready';
}

function buildPlanMatchAuditPayload(params: {
  matchId: string;
  matchStatus: string | null;
  plan: {
    id: string;
    status: string | null;
    activity: string | null;
    venue: string | null;
    startsAt: Date | null;
    updatedAt: Date;
  };
  memberId?: string | null;
  responseIntent?: PlanResponseIntent | null;
  dayOfSignalKind?: DateDaySignalKind | null;
  outcomeIntent?: OutcomeResolutionIntent | null;
  nextStepIntent?: NextStepIntent | null;
}) {
  return {
    targetType: 'match',
    targetId: params.matchId,
    matchStatus: params.matchStatus,
    planId: params.plan.id,
    planStatus: params.plan.status,
    planActivity: params.plan.activity,
    planVenue: params.plan.venue,
    planStartsAt: params.plan.startsAt?.toISOString() ?? null,
    planUpdatedAt: params.plan.updatedAt.toISOString(),
    memberId: params.memberId ?? null,
    responseIntent: params.responseIntent ?? null,
    dayOfSignalKind: params.dayOfSignalKind ?? null,
    outcomeIntent: params.outcomeIntent ?? null,
    nextStepIntent: params.nextStepIntent ?? null,
  };
}

async function ensurePlanMatchAuditEvent(params: {
  actor: string;
  matchId: string;
  eventType: string;
  notes: string;
  after: Prisma.InputJsonValue;
}) {
  const existingAudit = await prisma.adminAudit.findFirst({
    where: {
      action: params.eventType,
      entityType: 'match',
      entityId: params.matchId,
      notes: params.notes,
    },
    select: { id: true },
  });
  if (existingAudit) {
    return;
  }
  await prisma.adminAudit.create({
    data: {
      actor: params.actor,
      action: params.eventType,
      entityType: 'match',
      entityId: params.matchId,
      after: params.after,
      notes: params.notes,
    },
  });
}

function serializeDashboardWarmIntroViewerState(
  packet: WarmIntroPacketRecord,
  params: {
    memberId: string;
    memberSide: WarmIntroMemberSide;
  },
) {
  const state = getWarmIntroMemberState(packet.memberStates, {
    workflowStatus: packet.status,
    memberId: params.memberId,
    memberSide: params.memberSide,
  });
  return {
    lifecycleStatus: state.lifecycleStatus,
    viewedAt: state.viewedAt,
    responseIntent: state.responseIntent,
    respondedAt: state.respondedAt,
  };
}

function resolveMatchMemberSide(
  match: { a: string | null; b: string | null },
  userId: string,
): WarmIntroMemberSide | null {
  if (match.a === userId) {
    return 'member_a';
  }
  if (match.b === userId) {
    return 'member_b';
  }
  return null;
}

type DashboardWarmIntroMatchContext = {
  id: string;
  a: string | null;
  b: string | null;
  status?: string | null;
  chatOpenedAt?: Date | null;
  messages?: Array<{
    createdAt: Date;
  }>;
};

function buildWarmIntroConversationSignals(
  match: DashboardWarmIntroMatchContext,
): WarmIntroConversationSignals {
  return {
    matchStatus: match.status ?? null,
    chatOpenedAt: match.chatOpenedAt?.toISOString() ?? null,
    lastMessageAt: match.messages?.[0]?.createdAt.toISOString() ?? null,
    messageCount: match.messages?.length ?? 0,
  };
}

function buildWarmIntroAudienceMembers(match: { a: string | null; b: string | null }): Array<{
  memberId: string;
  memberSide: WarmIntroMemberSide;
}> {
  return [
    match.a
      ? {
          memberId: match.a,
          memberSide: 'member_a' as const,
        }
      : null,
    match.b
      ? {
          memberId: match.b,
          memberSide: 'member_b' as const,
        }
      : null,
  ].filter(
    (
      member,
    ): member is {
      memberId: string;
      memberSide: WarmIntroMemberSide;
    } => Boolean(member),
  );
}

function buildWarmIntroAuditPayload(action: {
  targetType: string;
  targetId: string;
  actionType: string;
  status: string;
  workflowStatus: string | null;
  summary: string;
}) {
  return {
    targetType: action.targetType,
    targetId: action.targetId,
    actionType: action.actionType,
    status: action.status,
    workflowStatus: action.workflowStatus,
    summary: action.summary,
  };
}

async function ensureConciergeIntroAuditEvent(params: {
  actor: string;
  actionId: string;
  eventType: string;
  after: Prisma.InputJsonValue;
  notes: string;
}) {
  const existingAudit = await prisma.adminAudit.findFirst({
    where: {
      action: params.eventType,
      entityType: 'concierge_action',
      entityId: params.actionId,
    },
    select: { id: true },
  });
  if (existingAudit) {
    return;
  }
  await prisma.adminAudit.create({
    data: {
      actor: params.actor,
      action: params.eventType,
      entityType: 'concierge_action',
      entityId: params.actionId,
      after: params.after,
      notes: params.notes,
    },
  });
}

function serializeDashboardWarmIntroPacket(
  packet: WarmIntroPacketRecord,
  params: {
    memberId: string;
    memberSide: WarmIntroMemberSide;
    audienceMembers: Array<{
      memberId: string;
      memberSide: WarmIntroMemberSide;
    }>;
    conversation?: WarmIntroConversationSignals | null;
  },
) {
  const viewerResolution = deriveWarmIntroViewerResolution({
    packet,
    audienceMembers: params.audienceMembers,
    viewerMemberId: params.memberId,
    viewerMemberSide: params.memberSide,
    conversation: params.conversation,
  });
  return {
    id: packet.id,
    status: packet.status,
    audience: packet.audience,
    headline: packet.headline,
    whyThisCouldWork: packet.whyThisCouldWork,
    conversationStarter: packet.conversationStarter,
    goodNextStep: packet.goodNextStep,
    safetyNote: packet.safetyNote,
    updatedAt: packet.updatedAt,
    viewerState: serializeDashboardWarmIntroViewerState(packet, params),
    resolution: viewerResolution,
  };
}

async function loadLatestDashboardWarmIntroPackets(
  matches: DashboardWarmIntroMatchContext[],
  userId: string,
) {
  const latestByMatch = new Map<string, ReturnType<typeof serializeDashboardWarmIntroPacket>>();
  if (!matches.length) {
    return latestByMatch;
  }

  const matchById = new Map(matches.map((match) => [match.id, match] as const));
  const actions = await prisma.conciergeAction.findMany({
    where: {
      targetType: 'match',
      targetId: { in: matches.map((match) => match.id) },
      actionType: WARM_INTRO_ACTION_TYPE,
      workflowStatus: 'ready',
    },
    orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
  });

  for (const action of actions) {
    if (latestByMatch.has(action.targetId)) {
      continue;
    }
    const match = matchById.get(action.targetId);
    const packet = serializeWarmIntroPacket(action);
    if (!match || !packet || packet.status !== 'ready') {
      continue;
    }
    const memberSide = resolveMatchMemberSide(match, userId);
    if (!memberSide || !warmIntroMatchesAudience(packet.audience, memberSide)) {
      continue;
    }
    const audienceMembers = buildWarmIntroAudienceMembers(match).filter((member) =>
      warmIntroMatchesAudience(packet.audience, member.memberSide),
    );
    latestByMatch.set(
      action.targetId,
      serializeDashboardWarmIntroPacket(packet, {
        memberId: userId,
        memberSide,
        audienceMembers,
        conversation: buildWarmIntroConversationSignals(match),
      }),
    );
  }

  return latestByMatch;
}

function isMissingMatchSlateTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ['matchslate', 'match_slates']);
}

async function loadDashboardChemistryReranks(
  userId: string,
): Promise<Map<string, ChemistryRerankMemberSummary>> {
  const slate = await prisma.matchSlate.findUnique({
    where: { userId },
    select: { data: true },
  });
  return parseChemistryRerankSummariesFromMatchSlate(slate?.data ?? null);
}

function isMissingRcfaTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ['rcfa_assessment_results', 'rcfaassessmentresult']);
}

async function buildProfileResponse(params: {
  requestOrigin: string | null;
  email: string | null;
  profile: {
    displayName: string;
    bio: string | null;
    photos: unknown;
  };
  valuesMap: JsonRecord;
  tierLabel: TierLabel;
}) {
  const mapValue = params.valuesMap;
  const storedPhotos = asProfilePhotos(params.profile.photos);
  const entries = await resolveProfilePhotoEntries(storedPhotos, params.requestOrigin, true);
  const photos = entries.map((entry) => entry.url);
  const photoLimit = getProfilePhotoLimit(params.tierLabel);
  return {
    displayName: params.profile.displayName,
    email: params.email,
    pronouns: asString(mapValue.pronouns),
    city: asString(mapValue.city),
    state: asString(mapValue.state),
    headline: asString(mapValue.headline),
    lookingFor: asString(mapValue.looking_for),
    bio: params.profile.bio ?? null,
    photos,
    photoIds: entries.map((entry) => entry.id),
    photoLimit,
    snapshotSummary: buildSnapshotSummary(mapValue),
  };
}

dashboardRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        profile: {
          select: {
            displayName: true,
            bio: true,
            photos: true,
          },
        },
        valuesMap: {
          select: {
            map: true,
          },
        },
        preferences: {
          select: {
            ageMin: true,
            ageMax: true,
            maxDistanceKm: true,
          },
        },
        phoneVerification: {
          select: {
            status: true,
            verifiedAt: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError(404, 'not_found');
    }

    const valuesMap = asRecord(user.valuesMap?.map);
    const snapshotSummary = buildSnapshotSummary(valuesMap);
    const hasIntakeSignals =
      Boolean(user.profile) ||
      Boolean(valuesMap.city) ||
      Boolean(valuesMap.relationship_intent) ||
      asStringArray(valuesMap.values).length > 0 ||
      asStringArray(valuesMap.interests).length > 0;
    const intakeStatus = user.intakeComplete
      ? 'submitted'
      : hasIntakeSignals
        ? 'in_progress'
        : 'not_started';
    const selfieStatus = normalizeSelfieStatus(user.selfieStatus);
    const phoneVerified = isPhoneVerified({
      phoneVerified: user.phoneVerified,
      phoneVerifiedAt: user.phoneVerifiedAt,
      phoneVerification: user.phoneVerification,
    });
    const phoneVerifiedAt = resolvePhoneVerifiedAt({
      phoneVerifiedAt: user.phoneVerifiedAt,
      phoneVerification: user.phoneVerification,
    });
    const tier = resolveMembershipTier({
      planStatus: user.planStatus,
      membershipActiveUntil: user.membershipActiveUntil,
      membershipSource: user.membershipSource,
      paypalPlanId: user.paypalSubscriptionId ?? null,
    });
    const tierLabel = formatTierLabel(tier);
    const requestOrigin = resolveRequestOrigin(req);
    const photoLimit = getProfilePhotoLimit(tierLabel);
    const profilePhotoValues = asProfilePhotos(user.profile?.photos);
    const profileEntries = await resolveProfilePhotoEntries(profilePhotoValues, requestOrigin, true);
    const profilePhotos = profileEntries.map((entry) => entry.url);

    const hasBio = Boolean(user.profile?.bio && user.profile.bio.trim().length > 0);
    const profileReadinessPercent = computeProfileReadiness({
      displayName: user.profile?.displayName ?? null,
      hasBio,
      hasLocation: Boolean(asString(valuesMap.city) || asString(valuesMap.state)),
      hasIntent: Boolean(snapshotSummary.relationshipIntent),
      hasInterestsOrValues:
        snapshotSummary.values.length > 0 || snapshotSummary.interests.length > 0,
      hasAgePrefs:
        typeof user.preferences?.ageMin === 'number' ||
        typeof user.preferences?.ageMax === 'number' ||
        Boolean(snapshotSummary.ageRange),
      phoneVerified,
      selfieApproved: selfieStatus === 'approved',
    });

    const excluded = await excludedMemberIds(userId);
    const matchRows = await prisma.match.findMany({
      where: {
        OR: [{ a: userId }, { b: userId }],
        AND: [{ a: { notIn: excluded } }, { b: { notIn: excluded } }],
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
        createdAt: true,
        chatOpenedAt: true,
        closesAt: true,
        userA: {
          select: {
            email: true,
            profile: { select: { displayName: true } },
          },
        },
        userB: {
          select: {
            email: true,
            profile: { select: { displayName: true } },
          },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            senderId: true,
            body: true,
            createdAt: true,
          },
        },
      },
    });

    const matchIds = matchRows.map((match) => match.id);
    const messageCountsByMatch = new Map<
      string,
      {
        total: number;
        viewer: number;
        other: number;
      }
    >();
    if (matchIds.length) {
      const messageCounts = await prisma.matchMessage.groupBy({
        by: ['matchId', 'senderId'],
        where: {
          matchId: { in: matchIds },
        },
        _count: {
          _all: true,
        },
      });
      for (const row of messageCounts) {
        const current = messageCountsByMatch.get(row.matchId) ?? {
          total: 0,
          viewer: 0,
          other: 0,
        };
        current.total += row._count._all;
        if (row.senderId === userId) {
          current.viewer += row._count._all;
        } else {
          current.other += row._count._all;
        }
        messageCountsByMatch.set(row.matchId, current);
      }
    }
    let latestDateStakeByMatch = new Map<string, ReturnType<typeof serializeDashboardDateStake>>();
    try {
      latestDateStakeByMatch = await loadLatestDashboardDateStakes(matchIds);
    } catch (error) {
      if (!isMissingDateStakeTableError(error)) {
        throw error;
      }
    }

    let latestPlanByMatch = new Map<string, ReturnType<typeof serializeDashboardPlanSummary>>();
    try {
      latestPlanByMatch = await loadLatestDashboardPlans(
        matchRows.map((match) => ({
          id: match.id,
          status: match.status,
          a: match.a,
          b: match.b,
        })),
        userId,
      );
    } catch (error) {
      if (
        !isMissingDatePlanTableError(error) &&
        !isMissingDatePlanResponseTableError(error) &&
        !isMissingDatePlanDayOfSignalTableError(error) &&
        !isMissingDatePlanOutcomeResolutionTableError(error) &&
        !isMissingDatePlanNextStepTableError(error) &&
        !isMissingFeedbackTableError(error)
      ) {
        throw error;
      }
    }

    const latestWarmIntroByMatch = await loadLatestDashboardWarmIntroPackets(
      matchRows.map((match) => ({
        id: match.id,
        a: match.a,
        b: match.b,
        status: match.status,
        chatOpenedAt: match.chatOpenedAt,
        messages: match.messages,
      })),
      userId,
    );
    const journeyExperiments = await resolveMemberJourneyExperimentContexts(
      userId,
      (req as any).requestId,
    );
    let chemistryRerankByPartnerId = new Map<string, ChemistryRerankMemberSummary>();
    try {
      chemistryRerankByPartnerId = await loadDashboardChemistryReranks(userId);
    } catch (error) {
      if (!isMissingMatchSlateTableError(error)) {
        throw error;
      }
    }

    const readStates = await prisma.matchReadState.findMany({ where: { userId, matchId: { in: matchRows.map(match => match.id) } } });
    const readByMatch = new Map(readStates.map(state => [state.matchId, state.readThroughAt]));
    const matchItems = matchRows.map((match) => {
      const partner = match.a === userId ? match.userB : match.userA;
      const partnerId = match.a === userId ? match.b : match.a;
      const partnerName = deriveDisplayName(
        partner?.profile?.displayName ?? null,
        partner?.email ?? null,
      );
      const lastMessage = match.messages[0];
      const chatOpenedAt = match.chatOpenedAt?.toISOString() ?? lastMessage?.createdAt.toISOString() ?? null;
      const messageCounts = messageCountsByMatch.get(match.id) ?? {
        total: lastMessage ? 1 : 0,
        viewer: lastMessage?.senderId === userId ? 1 : 0,
        other: lastMessage && lastMessage.senderId !== userId ? 1 : 0,
      };
      const unread = Boolean(lastMessage && lastMessage.senderId !== userId && (!readByMatch.get(match.id) || lastMessage.createdAt > readByMatch.get(match.id)!));
      const introWindowClosed = Boolean(
        match.closesAt && match.closesAt <= new Date() && !lastMessage,
      );
      return {
        matchId: match.id,
        partnerId,
        partnerName,
        status: match.status ?? 'unknown',
        createdAt: match.createdAt.toISOString(),
        chatOpenedAt,
        closesAt: match.closesAt?.toISOString() ?? null,
        introWindowClosed,
        unread,
        messageCount: messageCounts.total,
        viewerMessageCount: messageCounts.viewer,
        otherMemberMessageCount: messageCounts.other,
        dateStake: latestDateStakeByMatch.get(match.id) ?? null,
        plan: latestPlanByMatch.get(match.id) ?? null,
        warmIntro: latestWarmIntroByMatch.get(match.id) ?? null,
        chemistryRerank: chemistryRerankByPartnerId.get(partnerId ?? '') ?? null,
        experiments: journeyExperiments,
        lastMessage: lastMessage
          ? {
              id: lastMessage.id,
              text: lastMessage.body,
              createdAt: lastMessage.createdAt.toISOString(),
              isYou: lastMessage.senderId === userId,
            }
          : null,
      };
    });

    await Promise.all(
      matchItems.flatMap((item) => {
        const outcomeWrites: Array<Promise<unknown>> = [];
        if (journeyExperiments.warmIntroGuidance && item.warmIntro?.resolution.openerSentOrChatStarted) {
          outcomeWrites.push(
            recordJourneyExperimentOutcome({
              key: 'warm_intro_guidance_v1',
              userId,
              type: 'intro_guidance.chat_started',
              dedupeKey: `match:${item.matchId}:chat_started`,
              meta: {
                matchId: item.matchId,
                packetId: item.warmIntro.id,
              },
              requestId: (req as any).requestId,
            }),
          );
        }
        if (
          journeyExperiments.conversationReengagement &&
          hasReengagedConversation({
            matchStatus: item.status,
            viewerMessageCount: item.viewerMessageCount ?? 0,
            otherMessageCount: item.otherMemberMessageCount ?? 0,
            lastMessageAt: item.lastMessage ? new Date(item.lastMessage.createdAt) : null,
          })
        ) {
          outcomeWrites.push(
            recordJourneyExperimentOutcome({
              key: 'conversation_reengagement_v1',
              userId,
              type: 'conversation_reengagement.reengaged',
              dedupeKey: `match:${item.matchId}:reengaged`,
              meta: {
                matchId: item.matchId,
                viewerMessageCount: item.viewerMessageCount ?? 0,
                otherMessageCount: item.otherMemberMessageCount ?? 0,
              },
              requestId: (req as any).requestId,
            }),
          );
        }
        if (journeyExperiments.conversationReengagement && item.plan) {
          outcomeWrites.push(
            recordJourneyExperimentOutcome({
              key: 'conversation_reengagement_v1',
              userId,
              type: 'conversation_reengagement.plan_ready',
              dedupeKey: `match:${item.matchId}:plan:${item.plan.id}`,
              meta: {
                matchId: item.matchId,
                planId: item.plan.id,
                planStatus: item.plan.status,
              },
              requestId: (req as any).requestId,
            }),
          );
        }
        if (journeyExperiments.proposalAssist && hasProposalConfirmed(item.plan)) {
          outcomeWrites.push(
            recordJourneyExperimentOutcome({
              key: 'proposal_assist_v1',
              userId,
              type: 'proposal_assist.plan_confirmed',
              dedupeKey: `match:${item.matchId}:plan_confirmed:${item.plan?.id ?? 'unknown'}`,
              meta: {
                matchId: item.matchId,
                planId: item.plan?.id ?? null,
              },
              requestId: (req as any).requestId,
            }),
          );
        }
        outcomeWrites.push(
          ...buildChemistryDashboardOutcomeWrites({
            userId,
            matchId: item.matchId,
            requestId: (req as any).requestId ?? null,
            chemistryRerank: item.chemistryRerank,
            chatOpenedAt: item.chatOpenedAt,
            messageCount: item.messageCount,
            plan: item.plan,
          }),
        );
        return outcomeWrites;
      }),
    );

    const unreadMatchesCount = matchItems.reduce((count, item) => count + (item.unread ? 1 : 0), 0);
    const pendingMatchesCount = matchItems.reduce(
      (count, item) => count + (item.status === 'chat_pending' ? 1 : 0),
      0,
    );

    let conciergePreview: {
      threadId: string;
      lastMessage: { role: string; text: string; createdAt: string } | null;
    } | null = null;
    try {
      const thread = await prisma.conversationThread.findUnique({
        where: {
          userId_kind: {
            userId,
            kind: 'concierge',
          },
        },
        select: {
          id: true,
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              role: true,
              text: true,
              createdAt: true,
            },
          },
        },
      });
      if (thread) {
        const latest = thread.messages[0];
        conciergePreview = {
          threadId: thread.id,
          lastMessage: latest
            ? {
                role: latest.role,
                text: latest.text,
                createdAt: latest.createdAt.toISOString(),
              }
            : null,
        };
      }
    } catch (error) {
      if (!isMissingConversationTableError(error)) {
        throw error;
      }
    }

    const stakeWhere = {
      OR: [{ initiatorId: userId }, { counterpartId: userId }],
    };
    let stakePendingCount = 0;
    let stakeActiveCount = 0;
    try {
      [stakePendingCount, stakeActiveCount] = await Promise.all([
        prisma.dateStake.count({
          where: {
            ...stakeWhere,
            status: 'pending',
          },
        }),
        prisma.dateStake.count({
          where: {
            ...stakeWhere,
            status: { in: ['authorized', 'released_one', 'released_both'] },
          },
        }),
      ]);
    } catch (error) {
      if (!isMissingDateStakeTableError(error)) {
        throw error;
      }
    }

    let matchSlate: { nextDropAt: Date; generatedAt: Date; tier: string } | null = null;
    try {
      matchSlate = await prisma.matchSlate.findUnique({
        where: { userId },
        select: { nextDropAt: true, generatedAt: true, tier: true },
      });
    } catch (error) {
      if (!isMissingMatchSlateTableError(error)) {
        throw error;
      }
    }

    let latestRcfa: {
      interpretability: 'INTERPRETABLE' | 'CAUTION' | 'NOT_INTERPRETABLE';
      dataQualityScore: number;
      profileSummary: unknown;
    } | null = null;
    try {
      latestRcfa = await prisma.rcfaAssessmentResult.findFirst({
        where: { userId },
        orderBy: { completedAt: 'desc' },
        select: {
          interpretability: true,
          dataQualityScore: true,
          profileSummary: true,
        },
      });
    } catch (error) {
      if (!isMissingRcfaTableError(error)) {
        throw error;
      }
    }

    const [faceCheck, chemistry, operatingMetrics] = await Promise.all([
      getFaceCheckState(userId),
      getChemistryState(userId),
      buildMatchOperatingMetricsForUser(userId),
    ]);
    const actionPlan = buildMemberActionPlan({
      intakeStatus,
      profileReadinessPercent,
      membershipTier: tierLabel,
      profile: {
        displayName: user.profile?.displayName ?? null,
        hasBio,
        photoCount: profilePhotos.length,
        photoLimit,
      },
      snapshotSummary,
      verification: {
        phoneVerified,
        selfieStatus,
        faceCheckStatus: faceCheck.status,
      },
      rcfa: {
        status: user.rcfaStatus,
        interpretability: latestRcfa?.interpretability ?? null,
        dataQualityScore: latestRcfa?.dataQualityScore ?? null,
      },
      chemistry: {
        status: chemistry.status,
        hasInsights: chemistry.hasInsights,
        tagCount: Array.isArray(user.chemistryTags) ? user.chemistryTags.length : 0,
      },
      counts: {
        unreadMessages: unreadMatchesCount,
        newMatches: pendingMatchesCount,
      },
      matches: matchItems,
      dateStakes: {
        pendingCount: stakePendingCount,
        activeCount: stakeActiveCount,
      },
      behavior: operatingMetrics.personal,
    });
    const relationshipProfile = actionPlan.relationshipProfile;
    const nextBestActions = actionPlan.nextBestActions;

    res.json({
      ok: true,
      user: {
        id: user.id,
        name: deriveDisplayName(user.profile?.displayName ?? null, user.email),
        email: user.email,
      },
      launchGate: {
        mode: user.launchMode ?? null,
        checkedAt: user.launchCheckedAt?.toISOString() ?? null,
      },
      intake: {
        status: intakeStatus,
        lastUpdatedAt: user.verificationRefreshedAt?.toISOString() ?? user.createdAt.toISOString(),
      },
      nextBestActions,
      profileReadinessPercent,
      relationshipProfile,
      profile: {
        snapshotSummary,
        photos: profilePhotos,
        photoIds: profileEntries.map((entry) => entry.id),
        photoCount: profilePhotos.length,
        photoLimit,
      },
      verification: {
        phoneVerified,
        phoneVerifiedAt: phoneVerifiedAt?.toISOString() ?? null,
        selfieStatus,
        selfieReviewReason: user.selfieReviewReason ?? null,
        faceCheck,
      },
      chemistry: serializeChemistryStateForDashboard(chemistry),
      membership: {
        status: user.planStatus,
        tier: tierLabel,
        membershipSource: user.membershipSource ?? null,
        membershipActiveUntil: user.membershipActiveUntil?.toISOString() ?? null,
        paypalSubscriptionId: user.paypalSubscriptionId ?? null,
      },
      dateStakes: {
        pendingCount: stakePendingCount,
        activeCount: stakeActiveCount,
      },
      counts: {
        unreadMessages: unreadMatchesCount,
        newMatches: pendingMatchesCount,
      },
      messages: {
        concierge: conciergePreview,
        matches: matchItems.slice(0, 5),
      },
      operatingMetrics,
      agentFlags: getAgentClientFlags(),
      matchDrop: matchSlate
        ? {
            generatedAt: matchSlate.generatedAt.toISOString(),
            nextDropAt: matchSlate.nextDropAt.toISOString(),
            tier: matchSlate.tier,
          }
        : null,
    });
  }),
);

dashboardRouter.get(
  '/matches/:matchId/profile',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
        chatOpenedAt: true,
        userA: {
          select: {
            id: true,
            email: true,
            profile: {
              select: {
                displayName: true,
                birthdate: true,
                bio: true,
                photos: true,
              },
            },
            valuesMap: { select: { map: true } },
          },
        },
        userB: {
          select: {
            id: true,
            email: true,
            profile: {
              select: {
                displayName: true,
                birthdate: true,
                bio: true,
                photos: true,
              },
            },
            valuesMap: { select: { map: true } },
          },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            createdAt: true,
            senderId: true,
          },
        },
      },
    });

    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match profile.');
    }

    const partner = match.a === userId ? match.userB : match.userA;
    if (!partner || !partner.profile) {
      throw new AppError(404, 'profile_not_found', 'Match profile is unavailable.');
    }

    const requestOrigin = resolveRequestOrigin(req);
    const profileEntries = await resolveProfilePhotoEntries(
      asProfilePhotos(partner.profile.photos).slice(0, 6), requestOrigin, true,
    );
    const profilePhotos = profileEntries.map((entry) => entry.url);
    const mapValue = asRecord(partner.valuesMap?.map);
    let latestDateStake = null;
    try {
      const latestStakeByMatch = await loadLatestDashboardDateStakes([match.id]);
      latestDateStake = latestStakeByMatch.get(match.id) ?? null;
    } catch (error) {
      if (!isMissingDateStakeTableError(error)) {
        throw error;
      }
    }

    let latestPlan = null;
    try {
      const latestPlanByMatch = await loadLatestDashboardPlans(
        [
          {
            id: match.id,
            status: match.status,
            a: match.a,
            b: match.b,
          },
        ],
        userId,
      );
      latestPlan = latestPlanByMatch.get(match.id) ?? null;
    } catch (error) {
      if (
        !isMissingDatePlanTableError(error) &&
        !isMissingDatePlanResponseTableError(error) &&
        !isMissingDatePlanDayOfSignalTableError(error) &&
        !isMissingDatePlanOutcomeResolutionTableError(error) &&
        !isMissingDatePlanNextStepTableError(error) &&
        !isMissingFeedbackTableError(error)
      ) {
        throw error;
      }
    }

    const latestWarmIntroByMatch = await loadLatestDashboardWarmIntroPackets(
      [
        {
          id: match.id,
          a: match.a,
          b: match.b,
          status: match.status,
          chatOpenedAt: match.chatOpenedAt,
          messages: match.messages,
        },
      ],
      userId,
    );
    const journeyExperiments = await resolveMemberJourneyExperimentContexts(
      userId,
      (req as any).requestId,
    );
    const latestWarmIntro = latestWarmIntroByMatch.get(match.id) ?? null;
    let chemistryRerank: ChemistryRerankMemberSummary | null = null;
    try {
      chemistryRerank = (await loadDashboardChemistryReranks(userId)).get(partner.id) ?? null;
    } catch (error) {
      if (!isMissingMatchSlateTableError(error)) {
        throw error;
      }
    }

    if (journeyExperiments.warmIntroGuidance && latestWarmIntro?.resolution.openerSentOrChatStarted) {
      await recordJourneyExperimentOutcome({
        key: 'warm_intro_guidance_v1',
        userId,
        type: 'intro_guidance.chat_started',
        dedupeKey: `match:${match.id}:chat_started`,
        meta: {
          matchId: match.id,
          packetId: latestWarmIntro.id,
        },
        requestId: (req as any).requestId,
      });
    }
    if (
      journeyExperiments.conversationReengagement &&
      hasReengagedConversation({
        matchStatus: match.status,
        viewerMessageCount: match.messages[0]?.senderId === userId ? 1 : 0,
        otherMessageCount: match.messages[0] && match.messages[0].senderId !== userId ? 1 : 0,
        lastMessageAt: match.messages[0]?.createdAt ?? null,
      })
    ) {
      await recordJourneyExperimentOutcome({
        key: 'conversation_reengagement_v1',
        userId,
        type: 'conversation_reengagement.reengaged',
        dedupeKey: `match:${match.id}:reengaged`,
        meta: {
          matchId: match.id,
        },
        requestId: (req as any).requestId,
      });
    }
    if (journeyExperiments.conversationReengagement && latestPlan) {
      await recordJourneyExperimentOutcome({
        key: 'conversation_reengagement_v1',
        userId,
        type: 'conversation_reengagement.plan_ready',
        dedupeKey: `match:${match.id}:plan:${latestPlan.id}`,
        meta: {
          matchId: match.id,
          planId: latestPlan.id,
          planStatus: latestPlan.status,
        },
        requestId: (req as any).requestId,
      });
    }
    if (journeyExperiments.proposalAssist && hasProposalConfirmed(latestPlan)) {
      await recordJourneyExperimentOutcome({
        key: 'proposal_assist_v1',
        userId,
        type: 'proposal_assist.plan_confirmed',
        dedupeKey: `match:${match.id}:plan_confirmed:${latestPlan?.id ?? 'unknown'}`,
        meta: {
          matchId: match.id,
          planId: latestPlan?.id ?? null,
        },
        requestId: (req as any).requestId,
      });
    }
    await Promise.all(
      buildChemistryDashboardOutcomeWrites({
        userId,
        matchId: match.id,
        requestId: (req as any).requestId ?? null,
        chemistryRerank,
        chatOpenedAt:
          match.chatOpenedAt?.toISOString() ?? match.messages[0]?.createdAt.toISOString() ?? null,
        messageCount: match.messages.length,
        plan: latestPlan,
        includeMatchOpened: true,
      }),
    );

    res.json({
      ok: true,
      profile: {
        matchId: match.id,
        partnerId: partner.id,
        status: match.status ?? 'chat_pending',
        displayName: deriveDisplayName(partner.profile.displayName, partner.email),
        age: calculateAgeYears(partner.profile.birthdate),
        city: asString(mapValue.city),
        state: asString(mapValue.state),
        bio: partner.profile.bio ?? null,
        photos: profilePhotos,
        photoIds: profileEntries.map((entry) => entry.id),
        dateStake: latestDateStake,
        plan: latestPlan,
        warmIntro: latestWarmIntro,
        chemistryRerank,
        experiments: journeyExperiments,
        snapshotSummary: buildSnapshotSummary(mapValue),
      },
    });
  }),
);

dashboardRouter.post(
  '/experiments/exposure',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const payload = dashboardJourneyExperimentExposureSchema.parse(req.body ?? {});
    const match = await prisma.match.findUnique({
      where: { id: payload.matchId },
      select: {
        id: true,
        a: true,
        b: true,
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match.');
    }

    await recordJourneyExperimentExposure({
      key: payload.key as JourneyExperimentKey,
      userId,
      surface: payload.surface,
      dedupeKey: `match:${payload.matchId}`,
      requestId: (req as any).requestId,
    });

    res.json({ ok: true });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/warm-intro-viewed',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
        chatOpenedAt: true,
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            createdAt: true,
          },
        },
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match profile.');
    }

    const memberSide = resolveMatchMemberSide(match, userId);
    if (!memberSide) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match profile.');
    }
    const actions = await prisma.conciergeAction.findMany({
      where: {
        targetType: 'match',
        targetId: match.id,
        actionType: WARM_INTRO_ACTION_TYPE,
        workflowStatus: 'ready',
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
    });
    const packetAction =
      actions.find((action) => {
        const packet = serializeWarmIntroPacket(action);
        return Boolean(packet && warmIntroMatchesAudience(packet.audience, memberSide));
      }) ?? null;
    if (!packetAction) {
      throw new AppError(
        404,
        'warm_intro_not_found',
        'Warm intro guidance is unavailable for this match.',
      );
    }

    const packet = serializeWarmIntroPacket(packetAction);
    if (!packet) {
      throw new AppError(
        404,
        'warm_intro_not_found',
        'Warm intro guidance is unavailable for this match.',
      );
    }

    const actor = `member:${userId}`;
    const existingState = getWarmIntroMemberState(packet.memberStates, {
      workflowStatus: packet.status,
      memberId: userId,
      memberSide,
    });
    const existingViewAudit = await prisma.adminAudit.findFirst({
      where: {
        actor,
        action: 'concierge_intro.viewed',
        entityType: 'concierge_action',
        entityId: packetAction.id,
      },
      select: {
        id: true,
      },
    });
    const existingMatchViewAudit = await prisma.adminAudit.findFirst({
      where: {
        actor,
        action: 'concierge_intro.viewed',
        entityType: 'match',
        entityId: match.id,
      },
      select: {
        id: true,
      },
    });
    let nextPacketAction = packetAction;
    if (!existingState.viewedAt) {
      nextPacketAction = await prisma.conciergeAction.update({
        where: {
          id: packetAction.id,
        },
        data: {
          memberStateJson: upsertWarmIntroMemberState(packetAction.memberStateJson, {
            workflowStatus: packet.status,
            memberId: userId,
            memberSide,
            viewedAt: new Date().toISOString(),
          }),
        },
      });
    }

    if (!existingViewAudit) {
      await prisma.adminAudit.create({
        data: {
          actor,
          action: 'concierge_intro.viewed',
          entityType: 'concierge_action',
          entityId: packetAction.id,
          after: {
            targetType: packetAction.targetType,
            targetId: packetAction.targetId,
            actionType: packetAction.actionType,
            status: packetAction.status,
            workflowStatus: packetAction.workflowStatus,
            summary: packetAction.summary,
            memberId: userId,
            memberSide,
          } as Prisma.InputJsonValue,
          notes: `member warm intro view | matchId=${match.id}`,
        },
      });
    }
    if (!existingMatchViewAudit) {
      await prisma.adminAudit.create({
        data: {
          actor,
          action: 'concierge_intro.viewed',
          entityType: 'match',
          entityId: match.id,
          after: {
            targetType: packetAction.targetType,
            targetId: packetAction.targetId,
            actionType: packetAction.actionType,
            actionId: packetAction.id,
            status: packetAction.status,
            workflowStatus: packetAction.workflowStatus,
            summary: packetAction.summary,
            memberId: userId,
            memberSide,
          } as Prisma.InputJsonValue,
          notes: `member warm intro view | actionId=${packetAction.id}`,
        },
      });
    }

    const nextPacket = serializeWarmIntroPacket(nextPacketAction);
    const audienceMembers = buildWarmIntroAudienceMembers(match).filter((member) =>
      nextPacket ? warmIntroMatchesAudience(nextPacket.audience, member.memberSide) : true,
    );
    await recordJourneyExperimentOutcome({
      key: 'warm_intro_guidance_v1',
      userId,
      type: 'intro_guidance.viewed',
      dedupeKey: `match:${match.id}:packet:${packetAction.id}:viewed`,
      meta: {
        matchId: match.id,
        packetId: packetAction.id,
      },
      requestId: (req as any).requestId,
    });
    res.json({
      ok: true,
      warmIntro: nextPacket
        ? serializeDashboardWarmIntroPacket(nextPacket, {
            memberId: userId,
            memberSide,
            audienceMembers,
            conversation: buildWarmIntroConversationSignals(match),
          })
        : null,
    });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/warm-intro-response',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const payload = warmIntroResponseSchema.parse(req.body);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
        chatOpenedAt: true,
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            createdAt: true,
          },
        },
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match profile.');
    }

    const memberSide = resolveMatchMemberSide(match, userId);
    if (!memberSide) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match profile.');
    }

    const actions = await prisma.conciergeAction.findMany({
      where: {
        targetType: 'match',
        targetId: match.id,
        actionType: WARM_INTRO_ACTION_TYPE,
        workflowStatus: 'ready',
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
    });
    const packetAction =
      actions.find((action) => {
        const packet = serializeWarmIntroPacket(action);
        return Boolean(packet && warmIntroMatchesAudience(packet.audience, memberSide));
      }) ?? null;
    if (!packetAction) {
      throw new AppError(
        404,
        'warm_intro_not_found',
        'Warm intro guidance is unavailable for this match.',
      );
    }

    const packet = serializeWarmIntroPacket(packetAction);
    if (!packet) {
      throw new AppError(
        404,
        'warm_intro_not_found',
        'Warm intro guidance is unavailable for this match.',
      );
    }

    const existingState = getWarmIntroMemberState(packet.memberStates, {
      workflowStatus: packet.status,
      memberId: userId,
      memberSide,
    });

    if (
      existingState.responseIntent === payload.intent &&
      existingState.respondedAt &&
      existingState.viewedAt
    ) {
      const audienceMembers = buildWarmIntroAudienceMembers(match).filter((member) =>
        warmIntroMatchesAudience(packet.audience, member.memberSide),
      );
      res.json({
        ok: true,
        warmIntro: serializeDashboardWarmIntroPacket(packet, {
          memberId: userId,
          memberSide,
          audienceMembers,
          conversation: buildWarmIntroConversationSignals(match),
        }),
      });
      return;
    }

    const actor = `member:${userId}`;
    const viewedAt = existingState.viewedAt ?? new Date().toISOString();
    const respondedAt = new Date().toISOString();
    const nextStatus =
      payload.intent === 'interested' || payload.intent === 'need_help'
        ? 'needs_action'
        : payload.intent === 'not_now'
          ? 'waiting_on_member'
          : 'resolved';

    const updatedAction = await prisma.conciergeAction.update({
      where: {
        id: packetAction.id,
      },
      data: {
        status: nextStatus,
        memberStateJson: upsertWarmIntroMemberState(packetAction.memberStateJson, {
          workflowStatus: packet.status,
          memberId: userId,
          memberSide,
          viewedAt,
          responseIntent: payload.intent as WarmIntroResponseIntent,
          respondedAt,
        }),
      },
    });

    await prisma.adminAudit.create({
      data: {
        actor,
        action: 'concierge_intro.responded',
        entityType: 'concierge_action',
        entityId: packetAction.id,
        after: {
          targetType: packetAction.targetType,
          targetId: packetAction.targetId,
          actionType: packetAction.actionType,
          status: nextStatus,
          workflowStatus: packetAction.workflowStatus,
          summary: packetAction.summary,
          memberId: userId,
          memberSide,
          responseIntent: payload.intent,
          viewedAt,
          respondedAt,
        } as Prisma.InputJsonValue,
        notes: `member warm intro response | matchId=${match.id}`,
      },
    });

    const nextPacket = serializeWarmIntroPacket(updatedAction);
    const audienceMembers = buildWarmIntroAudienceMembers(match).filter((member) =>
      nextPacket ? warmIntroMatchesAudience(nextPacket.audience, member.memberSide) : true,
    );
    const resolutionSnapshot = nextPacket
      ? deriveWarmIntroResolutionSnapshot({
          packet: nextPacket,
          audienceMembers,
          conversation: buildWarmIntroConversationSignals(match),
        })
      : null;

    if (nextPacket && resolutionSnapshot?.status === 'intro_help_requested') {
      await ensureConciergeIntroAuditEvent({
        actor,
        actionId: packetAction.id,
        eventType: 'concierge_intro.help_requested',
        after: {
          ...buildWarmIntroAuditPayload({
            targetType: packetAction.targetType,
            targetId: packetAction.targetId,
            actionType: packetAction.actionType,
            status: nextStatus,
            workflowStatus: packetAction.workflowStatus,
            summary: packetAction.summary,
          }),
          memberId: userId,
          memberSide,
          responseIntent: payload.intent,
        } as Prisma.InputJsonValue,
        notes: `concierge opener help requested | matchId=${match.id}`,
      });
    }

    if (nextPacket && resolutionSnapshot?.mutualInterest) {
      await ensureConciergeIntroAuditEvent({
        actor,
        actionId: packetAction.id,
        eventType: 'concierge_intro.mutual_interest',
        after: {
          ...buildWarmIntroAuditPayload({
            targetType: packetAction.targetType,
            targetId: packetAction.targetId,
            actionType: packetAction.actionType,
            status: nextStatus,
            workflowStatus: packetAction.workflowStatus,
            summary: packetAction.summary,
          }),
          memberId: userId,
          memberSide,
          mutualInterest: true,
        } as Prisma.InputJsonValue,
        notes: `mutual intro interest is now on file | matchId=${match.id}`,
      });
    }

    if (nextPacket && resolutionSnapshot?.openerReady) {
      await ensureConciergeIntroAuditEvent({
        actor,
        actionId: packetAction.id,
        eventType: 'concierge_intro.opener_ready',
        after: {
          ...buildWarmIntroAuditPayload({
            targetType: packetAction.targetType,
            targetId: packetAction.targetId,
            actionType: packetAction.actionType,
            status: nextStatus,
            workflowStatus: packetAction.workflowStatus,
            summary: packetAction.summary,
          }),
          memberId: userId,
          memberSide,
          openerReady: true,
        } as Prisma.InputJsonValue,
        notes: `both members are warm and an opener is the next step | matchId=${match.id}`,
      });
    }

    await recordJourneyExperimentOutcome({
      key: 'warm_intro_guidance_v1',
      userId,
      type: 'intro_guidance.responded',
      dedupeKey: `match:${match.id}:packet:${packetAction.id}:intent:${payload.intent}`,
      meta: {
        matchId: match.id,
        packetId: packetAction.id,
        intent: payload.intent,
      },
      requestId: (req as any).requestId,
    });

    res.json({
      ok: true,
      warmIntro: nextPacket
        ? serializeDashboardWarmIntroPacket(nextPacket, {
            memberId: userId,
            memberSide,
            audienceMembers,
            conversation: buildWarmIntroConversationSignals(match),
          })
        : null,
    });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/plan',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const payload = matchPlanCreateSchema.parse(req.body);
    const startsAt = parseIsoDateInput(payload.startsAt);
    if (!startsAt) {
      throw new AppError(400, 'validation_error', 'Enter a valid plan time.', {
        reason: 'invalid_plan_time',
        fields: { startsAt: ['Enter a valid plan time.'] },
      });
    }
    if (startsAt.getTime() < Date.now()) {
      throw new AppError(400, 'validation_error', 'Plan time needs to be in the future.', {
        reason: 'plan_time_in_past',
        fields: { startsAt: ['Plan time needs to be in the future.'] },
      });
    }

    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match.');
    }

    if (mobileEnabled()) {
      const current = await prisma.datePlan.findFirst({ where: { matchId: match.id }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }] });
      await actOnDateJourney(userId, match.id, {
        ...payload, action: 'propose',
        planId: payload.planId === undefined ? current?.id ?? null : payload.planId,
        updatedAt: payload.updatedAt === undefined ? current?.updatedAt.toISOString() ?? null : payload.updatedAt,
      });
      res.json({ ok: true, plan: await serializeLatestPlanForUser({ matchId: match.id, userId, matchStatus: match.status }) });
      return;
    }

    const actor = `member:${userId}`;
    let recordedPlanId: string | null = null;
    try {
      const latestExistingPlan = await prisma.datePlan.findFirst({
        where: { matchId: match.id },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          activity: true,
          venue: true,
          startsAt: true,
          status: true,
          updatedAt: true,
          responses: {
            orderBy: { updatedAt: 'desc' },
            select: {
              userId: true,
              intent: true,
              respondedAt: true,
            },
          },
        },
      });

      const shouldUpdateExisting =
        latestExistingPlan &&
        normalizeEntityStatus(latestExistingPlan.status, 'confirmed').toLowerCase() !==
          'canceled' &&
        normalizeEntityStatus(latestExistingPlan.status, 'confirmed').toLowerCase() !==
          'cancelled' &&
        (!latestExistingPlan.startsAt ||
          latestExistingPlan.startsAt.getTime() >= Date.now() - 12 * 60 * 60 * 1000);

      const nextPlan = shouldUpdateExisting
        ? await prisma.datePlan.update({
            where: { id: latestExistingPlan.id },
            data: {
              activity: payload.activity,
              venue: payload.venue,
              startsAt,
              status: 'confirmed',
            },
            select: {
              id: true,
              activity: true,
              venue: true,
              startsAt: true,
              status: true,
              updatedAt: true,
            },
          })
        : await prisma.datePlan.create({
            data: {
              matchId: match.id,
              activity: payload.activity,
              venue: payload.venue,
              startsAt,
              status: 'confirmed',
            },
            select: {
              id: true,
              activity: true,
              venue: true,
              startsAt: true,
              status: true,
              updatedAt: true,
            },
          });
      recordedPlanId = nextPlan.id;

      const respondedAt = new Date();
      await prisma.datePlanResponse.upsert({
        where: {
          planId_userId: {
            planId: nextPlan.id,
            userId,
          },
        },
        update: {
          viewedAt: respondedAt,
          intent: 'confirm_interest',
          respondedAt,
        },
        create: {
          planId: nextPlan.id,
          userId,
          viewedAt: respondedAt,
          intent: 'confirm_interest',
          respondedAt,
        },
      });

      await prisma.adminAudit.create({
        data: {
          actor,
          action: PLAN_RESPONSE_MATCH_EVENT_TYPES.submitted,
          entityType: 'match',
          entityId: match.id,
          after: buildPlanMatchAuditPayload({
            matchId: match.id,
            matchStatus: match.status,
            plan: nextPlan,
            memberId: userId,
            responseIntent: 'confirm_interest',
          }) as Prisma.InputJsonValue,
          notes: `plan response submitted | matchId=${match.id} | planId=${nextPlan.id} | memberId=${userId} | intent=confirm_interest | respondedAt=${respondedAt.toISOString()}`,
        },
      });

      if (shouldUpdateExisting) {
        const otherCurrentResponses =
          latestExistingPlan?.responses.filter(
            (response) => response.userId !== userId && Boolean(response.respondedAt),
          ) ?? [];
        if (otherCurrentResponses.length > 0) {
          await ensurePlanMatchAuditEvent({
            actor,
            matchId: match.id,
            eventType: PLAN_RESPONSE_MATCH_EVENT_TYPES.reconfirmRequested,
            after: buildPlanMatchAuditPayload({
              matchId: match.id,
              matchStatus: match.status,
              plan: nextPlan,
              memberId: userId,
            }) as Prisma.InputJsonValue,
            notes: `plan reconfirm requested | matchId=${match.id} | planId=${nextPlan.id} | planUpdatedAt=${nextPlan.updatedAt.toISOString()}`,
          });
        }
      }
    } catch (error) {
      if (isMissingDatePlanTableError(error) || isMissingDatePlanResponseTableError(error)) {
        throw new AppError(503, 'plan_unavailable', 'Plan confirmation is unavailable right now.', {
          reason: 'plan_storage_unavailable',
        });
      }
      throw error;
    }

    let plan: ReturnType<typeof serializeDashboardPlanSummary> | null = null;
    try {
      plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanResponseTableError(error) ||
        isMissingDatePlanDayOfSignalTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingDatePlanNextStepTableError(error) ||
        isMissingFeedbackTableError(error)
      ) {
        throw new AppError(503, 'plan_unavailable', 'Plan confirmation is unavailable right now.', {
          reason: 'plan_storage_unavailable',
        });
      }
      throw error;
    }

    if (recordedPlanId) {
      await recordJourneyExperimentOutcome({
        key: 'proposal_assist_v1',
        userId,
        type: 'proposal_assist.responded',
        dedupeKey: `match:${match.id}:plan:${recordedPlanId}:intent:confirm_interest`,
        meta: {
          matchId: match.id,
          planId: recordedPlanId,
          intent: 'confirm_interest',
        },
        requestId: (req as any).requestId,
      });
      if (hasProposalConfirmed(plan)) {
        await recordJourneyExperimentOutcome({
          key: 'proposal_assist_v1',
          userId,
          type: 'proposal_assist.plan_confirmed',
          dedupeKey: `match:${match.id}:plan_confirmed:${recordedPlanId}`,
          meta: {
            matchId: match.id,
            planId: recordedPlanId,
          },
          requestId: (req as any).requestId,
        });
      }
    }

    res.json({
      ok: true,
      plan,
    });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/plan-response-viewed',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match.');
    }

    const actor = `member:${userId}`;
    let latestPlan: {
      id: string;
      matchId: string | null;
      activity: string | null;
      venue: string | null;
      startsAt: Date | null;
      status: string | null;
      updatedAt: Date;
    } | null = null;
    let latestResponse: {
      userId: string;
      viewedAt: Date | null;
      intent: string | null;
      respondedAt: Date | null;
    } | null = null;
    try {
      latestPlan = await loadLatestPlanRecordForMatch(match.id);
      if (latestPlan) {
        latestResponse = await loadLatestPlanResponseForUser(latestPlan.id, userId);
      }
    } catch (error) {
      if (isMissingDatePlanTableError(error) || isMissingDatePlanResponseTableError(error)) {
        throw new AppError(503, 'plan_unavailable', 'Plan confirmation is unavailable right now.', {
          reason: 'plan_storage_unavailable',
        });
      }
      throw error;
    }

    if (!latestPlan) {
      throw new AppError(
        404,
        'plan_not_found',
        'A confirmed plan is required before you can log a response view.',
      );
    }

    const alreadyViewedCurrentPlan =
      latestResponse?.viewedAt != null &&
      latestResponse.viewedAt.getTime() >= latestPlan.updatedAt.getTime();
    if (!alreadyViewedCurrentPlan) {
      const viewedAt = new Date();
      try {
        await prisma.datePlanResponse.upsert({
          where: {
            planId_userId: {
              planId: latestPlan.id,
              userId,
            },
          },
          update: {
            viewedAt,
          },
          create: {
            planId: latestPlan.id,
            userId,
            viewedAt,
          },
        });
      } catch (error) {
        if (isMissingDatePlanResponseTableError(error)) {
          throw new AppError(
            503,
            'plan_unavailable',
            'Plan confirmation is unavailable right now.',
            {
              reason: 'plan_storage_unavailable',
            },
          );
        }
        throw error;
      }

      await ensurePlanMatchAuditEvent({
        actor,
        matchId: match.id,
        eventType: PLAN_RESPONSE_MATCH_EVENT_TYPES.viewed,
        after: buildPlanMatchAuditPayload({
          matchId: match.id,
          matchStatus: match.status,
          plan: latestPlan,
          memberId: userId,
        }) as Prisma.InputJsonValue,
        notes: `plan response viewed | matchId=${match.id} | planId=${latestPlan.id} | memberId=${userId} | planUpdatedAt=${latestPlan.updatedAt.toISOString()}`,
      });
    }

    let plan: ReturnType<typeof serializeDashboardPlanSummary> | null = null;
    try {
      plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanResponseTableError(error) ||
        isMissingDatePlanDayOfSignalTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingDatePlanNextStepTableError(error) ||
        isMissingFeedbackTableError(error)
      ) {
        throw new AppError(503, 'plan_unavailable', 'Plan confirmation is unavailable right now.', {
          reason: 'plan_storage_unavailable',
        });
      }
      throw error;
    }

    res.json({
      ok: true,
      plan,
    });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/date-day-viewed',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match.');
    }

    const actor = `member:${userId}`;
    let latestPlan: {
      id: string;
      matchId: string | null;
      activity: string | null;
      venue: string | null;
      startsAt: Date | null;
      status: string | null;
      updatedAt: Date;
    } | null = null;
    let latestSignal: {
      userId: string;
      viewedAt: Date | null;
      kind: string | null;
      signaledAt: Date | null;
    } | null = null;
    try {
      latestPlan = await loadLatestPlanRecordForMatch(match.id);
      if (latestPlan) {
        latestSignal = await loadLatestPlanDayOfSignalForUser(latestPlan.id, userId);
      }
    } catch (error) {
      if (isMissingDatePlanTableError(error) || isMissingDatePlanDayOfSignalTableError(error)) {
        throw new AppError(
          503,
          'date_day_unavailable',
          'Date-day check-ins are unavailable right now.',
          {
            reason: 'date_day_storage_unavailable',
          },
        );
      }
      throw error;
    }

    if (!latestPlan) {
      throw new AppError(
        404,
        'plan_not_found',
        'A confirmed plan is required before you can log a date-day check-in view.',
      );
    }

    const viewerState = serializeDateDayViewerState({
      matchStatus: match.status,
      hasPlan: true,
      planStatus: latestPlan.status,
      planStartsAt: latestPlan.startsAt,
      planUpdatedAt: latestPlan.updatedAt,
      feedbackSubmitted: false,
      signal: latestSignal
        ? {
            userId: latestSignal.userId,
            viewedAt: latestSignal.viewedAt,
            kind: normalizeDateDaySignalKind(latestSignal.kind),
            signaledAt: latestSignal.signaledAt,
          }
        : null,
    });

    if (viewerState?.status === 'plan_upcoming') {
      throw new AppError(
        409,
        'date_day_not_ready',
        'Date-day check-ins open within 24 hours of the confirmed plan.',
      );
    }

    const alreadyViewedCurrentPlan =
      latestSignal?.viewedAt != null &&
      latestSignal.viewedAt.getTime() >= latestPlan.updatedAt.getTime();
    if (!alreadyViewedCurrentPlan) {
      const viewedAt = new Date();
      try {
        await prisma.datePlanDayOfSignal.upsert({
          where: {
            planId_userId: {
              planId: latestPlan.id,
              userId,
            },
          },
          update: {
            viewedAt,
          },
          create: {
            planId: latestPlan.id,
            userId,
            viewedAt,
          },
        });
      } catch (error) {
        if (isMissingDatePlanDayOfSignalTableError(error)) {
          throw new AppError(
            503,
            'date_day_unavailable',
            'Date-day check-ins are unavailable right now.',
            {
              reason: 'date_day_storage_unavailable',
            },
          );
        }
        throw error;
      }

      await ensurePlanMatchAuditEvent({
        actor,
        matchId: match.id,
        eventType: PLAN_DAY_OF_MATCH_EVENT_TYPES.viewed,
        after: buildPlanMatchAuditPayload({
          matchId: match.id,
          matchStatus: match.status,
          plan: latestPlan,
          memberId: userId,
        }) as Prisma.InputJsonValue,
        notes: `plan day-of viewed | matchId=${match.id} | planId=${latestPlan.id} | memberId=${userId} | planUpdatedAt=${latestPlan.updatedAt.toISOString()}`,
      });
    }

    let plan: ReturnType<typeof serializeDashboardPlanSummary> | null = null;
    try {
      plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanResponseTableError(error) ||
        isMissingDatePlanDayOfSignalTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingDatePlanNextStepTableError(error) ||
        isMissingFeedbackTableError(error)
      ) {
        throw new AppError(
          503,
          'date_day_unavailable',
          'Date-day check-ins are unavailable right now.',
          {
            reason: 'date_day_storage_unavailable',
          },
        );
      }
      throw error;
    }

    res.json({
      ok: true,
      plan,
    });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/date-day-signal',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const payload = matchDateDaySignalSchema.parse(req.body);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match.');
    }

    const actor = `member:${userId}`;
    let latestPlan: {
      id: string;
      matchId: string | null;
      activity: string | null;
      venue: string | null;
      startsAt: Date | null;
      status: string | null;
      updatedAt: Date;
    } | null = null;
    let latestSignal: {
      userId: string;
      viewedAt: Date | null;
      kind: string | null;
      signaledAt: Date | null;
    } | null = null;
    try {
      latestPlan = await loadLatestPlanRecordForMatch(match.id);
      if (latestPlan) {
        latestSignal = await loadLatestPlanDayOfSignalForUser(latestPlan.id, userId);
      }
    } catch (error) {
      if (isMissingDatePlanTableError(error) || isMissingDatePlanDayOfSignalTableError(error)) {
        throw new AppError(
          503,
          'date_day_unavailable',
          'Date-day check-ins are unavailable right now.',
          {
            reason: 'date_day_storage_unavailable',
          },
        );
      }
      throw error;
    }

    if (!latestPlan) {
      throw new AppError(
        404,
        'plan_not_found',
        'A confirmed plan is required before you can send a date-day signal.',
      );
    }

    const viewerState = serializeDateDayViewerState({
      matchStatus: match.status,
      hasPlan: true,
      planStatus: latestPlan.status,
      planStartsAt: latestPlan.startsAt,
      planUpdatedAt: latestPlan.updatedAt,
      feedbackSubmitted: false,
      signal: latestSignal
        ? {
            userId: latestSignal.userId,
            viewedAt: latestSignal.viewedAt,
            kind: normalizeDateDaySignalKind(latestSignal.kind),
            signaledAt: latestSignal.signaledAt,
          }
        : null,
    });

    if (!isDateDaySignalWindowOpen(viewerState)) {
      throw new AppError(
        409,
        'date_day_not_ready',
        'Date-day signals are only available once the plan enters the same-day window.',
      );
    }

    const normalizedKind = normalizeDateDaySignalKind(payload.kind);
    if (!normalizedKind) {
      throw new AppError(400, 'validation_error', 'Enter a valid date-day signal.', {
        reason: 'invalid_date_day_signal',
      });
    }

    const currentKind = normalizeDateDaySignalKind(latestSignal?.kind);
    const currentSignalStillLive =
      latestSignal?.signaledAt != null &&
      latestSignal.signaledAt.getTime() >= latestPlan.updatedAt.getTime();
    if (currentSignalStillLive && currentKind === normalizedKind) {
      const plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
      res.json({
        ok: true,
        plan,
      });
      return;
    }

    const signaledAt = new Date();
    const currentViewedStillLive =
      latestSignal?.viewedAt != null &&
      latestSignal.viewedAt.getTime() >= latestPlan.updatedAt.getTime();
    try {
      await prisma.datePlanDayOfSignal.upsert({
        where: {
          planId_userId: {
            planId: latestPlan.id,
            userId,
          },
        },
        update: {
          viewedAt: currentViewedStillLive ? (latestSignal?.viewedAt ?? signaledAt) : signaledAt,
          kind: normalizedKind,
          signaledAt,
        },
        create: {
          planId: latestPlan.id,
          userId,
          viewedAt: signaledAt,
          kind: normalizedKind,
          signaledAt,
        },
      });
    } catch (error) {
      if (isMissingDatePlanDayOfSignalTableError(error)) {
        throw new AppError(
          503,
          'date_day_unavailable',
          'Date-day check-ins are unavailable right now.',
          {
            reason: 'date_day_storage_unavailable',
          },
        );
      }
      throw error;
    }

    const eventType =
      normalizedKind === 'still_on'
        ? PLAN_DAY_OF_MATCH_EVENT_TYPES.stillOn
        : normalizedKind === 'running_late'
          ? PLAN_DAY_OF_MATCH_EVENT_TYPES.runningLate
          : normalizedKind === 'need_new_time'
            ? PLAN_DAY_OF_MATCH_EVENT_TYPES.needsNewTime
            : normalizedKind === 'help_me'
              ? PLAN_DAY_OF_MATCH_EVENT_TYPES.helpRequested
              : PLAN_DAY_OF_MATCH_EVENT_TYPES.noShowReported;

    const after = buildPlanMatchAuditPayload({
      matchId: match.id,
      matchStatus: match.status,
      plan: latestPlan,
      memberId: userId,
      dayOfSignalKind: normalizedKind,
    }) as Prisma.InputJsonValue;

    await prisma.adminAudit.create({
      data: {
        actor,
        action: eventType,
        entityType: 'match',
        entityId: match.id,
        after,
        notes: `plan day-of signal ${normalizedKind} | matchId=${match.id} | planId=${latestPlan.id} | memberId=${userId} | signaledAt=${signaledAt.toISOString()}`,
      },
    });

    let plan: ReturnType<typeof serializeDashboardPlanSummary> | null = null;
    try {
      plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanResponseTableError(error) ||
        isMissingDatePlanDayOfSignalTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingDatePlanNextStepTableError(error) ||
        isMissingFeedbackTableError(error)
      ) {
        throw new AppError(
          503,
          'date_day_unavailable',
          'Date-day check-ins are unavailable right now.',
          {
            reason: 'date_day_storage_unavailable',
          },
        );
      }
      throw error;
    }

    res.json({
      ok: true,
      plan,
    });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/plan-response',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const payload = matchPlanResponseSchema.parse(req.body);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match.');
    }

    if (mobileEnabled()) {
      const current = await prisma.datePlan.findFirst({ where: { matchId: match.id }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }] });
      await actOnDateJourney(userId, match.id, {
        ...payload, action: 'respond',
        planId: payload.planId === undefined ? current?.id ?? null : payload.planId,
        updatedAt: payload.updatedAt === undefined ? current?.updatedAt.toISOString() ?? null : payload.updatedAt,
      });
      res.json({ ok: true, plan: await serializeLatestPlanForUser({ matchId: match.id, userId, matchStatus: match.status }) });
      return;
    }

    const actor = `member:${userId}`;
    let latestPlan: {
      id: string;
      matchId: string | null;
      activity: string | null;
      venue: string | null;
      startsAt: Date | null;
      status: string | null;
      updatedAt: Date;
    } | null = null;
    let latestResponse: {
      userId: string;
      viewedAt: Date | null;
      intent: string | null;
      respondedAt: Date | null;
    } | null = null;
    try {
      latestPlan = await loadLatestPlanRecordForMatch(match.id);
      if (latestPlan) {
        latestResponse = await loadLatestPlanResponseForUser(latestPlan.id, userId);
      }
    } catch (error) {
      if (isMissingDatePlanTableError(error) || isMissingDatePlanResponseTableError(error)) {
        throw new AppError(503, 'plan_unavailable', 'Plan confirmation is unavailable right now.', {
          reason: 'plan_storage_unavailable',
        });
      }
      throw error;
    }

    if (!latestPlan) {
      throw new AppError(
        404,
        'plan_not_found',
        'A confirmed plan is required before you can respond to it.',
      );
    }

    const normalizedIntent = normalizePlanResponseIntent(payload.intent);
    if (!normalizedIntent) {
      throw new AppError(400, 'validation_error', 'Enter a valid plan response.', {
        reason: 'invalid_plan_response',
      });
    }

    const currentIntent = normalizePlanResponseIntent(latestResponse?.intent);
    const currentResponseStillLive =
      latestResponse?.respondedAt != null &&
      latestResponse.respondedAt.getTime() >= latestPlan.updatedAt.getTime();
    if (currentResponseStillLive && currentIntent === normalizedIntent) {
      const plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
      res.json({
        ok: true,
        plan,
      });
      return;
    }

    const respondedAt = new Date();
    const currentViewedStillLive =
      latestResponse?.viewedAt != null &&
      latestResponse.viewedAt.getTime() >= latestPlan.updatedAt.getTime();
    try {
      await prisma.datePlanResponse.upsert({
        where: {
          planId_userId: {
            planId: latestPlan.id,
            userId,
          },
        },
        update: {
          viewedAt: currentViewedStillLive
            ? (latestResponse?.viewedAt ?? respondedAt)
            : respondedAt,
          intent: normalizedIntent,
          respondedAt,
        },
        create: {
          planId: latestPlan.id,
          userId,
          viewedAt: respondedAt,
          intent: normalizedIntent,
          respondedAt,
        },
      });
    } catch (error) {
      if (isMissingDatePlanResponseTableError(error)) {
        throw new AppError(503, 'plan_unavailable', 'Plan confirmation is unavailable right now.', {
          reason: 'plan_storage_unavailable',
        });
      }
      throw error;
    }

    const baseAfter = buildPlanMatchAuditPayload({
      matchId: match.id,
      matchStatus: match.status,
      plan: latestPlan,
      memberId: userId,
      responseIntent: normalizedIntent,
    }) as Prisma.InputJsonValue;

    await prisma.adminAudit.create({
      data: {
        actor,
        action: PLAN_RESPONSE_MATCH_EVENT_TYPES.submitted,
        entityType: 'match',
        entityId: match.id,
        after: baseAfter,
        notes: `plan response submitted | matchId=${match.id} | planId=${latestPlan.id} | memberId=${userId} | intent=${normalizedIntent} | respondedAt=${respondedAt.toISOString()}`,
      },
    });

    const specificEventType =
      normalizedIntent === 'need_different_time'
        ? PLAN_RESPONSE_MATCH_EVENT_TYPES.needsNewTime
        : normalizedIntent === 'ask_concierge_for_help'
          ? PLAN_RESPONSE_MATCH_EVENT_TYPES.helpRequested
          : normalizedIntent === 'need_more_chat_first' ||
              normalizedIntent === 'not_interested_in_this_plan'
            ? PLAN_RESPONSE_MATCH_EVENT_TYPES.notReady
            : null;
    if (specificEventType) {
      await prisma.adminAudit.create({
        data: {
          actor,
          action: specificEventType,
          entityType: 'match',
          entityId: match.id,
          after: baseAfter,
          notes: `plan response ${specificEventType} | matchId=${match.id} | planId=${latestPlan.id} | memberId=${userId} | intent=${normalizedIntent} | respondedAt=${respondedAt.toISOString()}`,
        },
      });
    }

    let plan: ReturnType<typeof serializeDashboardPlanSummary> | null = null;
    try {
      plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanResponseTableError(error) ||
        isMissingDatePlanDayOfSignalTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingDatePlanNextStepTableError(error) ||
        isMissingFeedbackTableError(error)
      ) {
        throw new AppError(503, 'plan_unavailable', 'Plan confirmation is unavailable right now.', {
          reason: 'plan_storage_unavailable',
        });
      }
      throw error;
    }

    res.json({
      ok: true,
      plan,
    });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/plan-feedback',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const payload = matchPlanFeedbackSchema.parse(req.body);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match.');
    }

    let latestPlan: {
      id: string;
      activity: string | null;
      venue: string | null;
      startsAt: Date | null;
      status: string | null;
    } | null = null;
    try {
      latestPlan = await prisma.datePlan.findFirst({
        where: { matchId: match.id },
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          activity: true,
          venue: true,
          startsAt: true,
          status: true,
          updatedAt: true,
        },
      });
    } catch (error) {
      if (isMissingDatePlanTableError(error)) {
        throw new AppError(
          503,
          'plan_unavailable',
          'Follow-through check-ins are unavailable right now.',
          {
            reason: 'plan_storage_unavailable',
          },
        );
      }
      throw error;
    }

    if (!latestPlan) {
      throw new AppError(
        404,
        'plan_not_found',
        'Confirm a plan before you submit a follow-through check-in.',
      );
    }
    if (latestPlan.startsAt && latestPlan.startsAt.getTime() > Date.now()) {
      throw new AppError(
        409,
        'plan_feedback_not_ready',
        'Check back in after the scheduled plan time passes.',
        {
          reason: 'plan_feedback_too_early',
        },
      );
    }

    const scores = {
      followUpInterest: payload.followUpInterest,
      connection: payload.connection,
      logistics: payload.logistics,
      feltSafe: payload.feltSafe,
    };

    try {
      const existingFeedback = await prisma.feedback.findFirst({
        where: {
          dateId: latestPlan.id,
          fromUser: userId,
        },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
        },
      });

      if (existingFeedback) {
        await prisma.feedback.update({
          where: { id: existingFeedback.id },
          data: {
            scores: scores as any,
            notes: payload.notes ? payload.notes.trim() : null,
          },
          select: {
            id: true,
            createdAt: true,
            scores: true,
            notes: true,
          },
        });
      } else {
        await prisma.feedback.create({
          data: {
            dateId: latestPlan.id,
            fromUser: userId,
            scores: scores as any,
            notes: payload.notes ? payload.notes.trim() : null,
          },
          select: {
            id: true,
            createdAt: true,
            scores: true,
            notes: true,
          },
        });
      }
    } catch (error) {
      if (
        isMissingFeedbackTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error)
      ) {
        throw new AppError(
          503,
          'plan_feedback_unavailable',
          'Follow-through check-ins are unavailable right now.',
          {
            reason: 'feedback_storage_unavailable',
          },
        );
      }
      throw error;
    }

    let plan: ReturnType<typeof serializeDashboardPlanSummary> | null = null;
    try {
      plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanResponseTableError(error) ||
        isMissingDatePlanDayOfSignalTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingDatePlanNextStepTableError(error) ||
        isMissingFeedbackTableError(error)
      ) {
        throw new AppError(
          503,
          'plan_feedback_unavailable',
          'Follow-through check-ins are unavailable right now.',
          {
            reason: 'feedback_storage_unavailable',
          },
        );
      }
      throw error;
    }

    res.json({
      ok: true,
      plan,
    });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/outcome-resolution-viewed',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match.');
    }

    const actor = `member:${userId}`;
    let latestPlan: {
      id: string;
      matchId: string | null;
      activity: string | null;
      venue: string | null;
      startsAt: Date | null;
      status: string | null;
      updatedAt: Date;
    } | null = null;
    let latestOutcome: {
      userId: string;
      viewedAt: Date | null;
      intent: string | null;
      respondedAt: Date | null;
    } | null = null;
    try {
      latestPlan = await loadLatestPlanRecordForMatch(match.id);
      if (latestPlan) {
        latestOutcome = await loadLatestPlanOutcomeResolutionForUser(latestPlan.id, userId);
      }
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error)
      ) {
        throw new AppError(
          503,
          'outcome_resolution_unavailable',
          'Outcome check-ins are unavailable right now.',
          {
            reason: 'outcome_resolution_storage_unavailable',
          },
        );
      }
      throw error;
    }

    if (!latestPlan) {
      throw new AppError(
        404,
        'plan_not_found',
        'A confirmed plan is required before you can save an outcome check-in view.',
      );
    }

    const viewerState = serializeOutcomeResolutionState({
      matchStatus: match.status,
      hasPlan: true,
      planStatus: latestPlan.status,
      planStartsAt: latestPlan.startsAt,
      planUpdatedAt: latestPlan.updatedAt,
      outcome: latestOutcome
        ? {
            userId: latestOutcome.userId,
            viewedAt: latestOutcome.viewedAt,
            intent: normalizeOutcomeResolutionIntent(latestOutcome.intent),
            respondedAt: latestOutcome.respondedAt,
          }
        : null,
    });

    if (viewerState?.status === 'conversation_closed') {
      throw new AppError(
        409,
        'conversation_closed',
        'This conversation is closed, so the outcome loop is no longer active.',
      );
    }

    if (!viewerState || viewerState.status === 'no_outcome_resolution_needed') {
      throw new AppError(
        409,
        'outcome_resolution_not_ready',
        'Outcome check-ins open after the scheduled plan time passes on a live plan.',
      );
    }

    const alreadyViewedCurrentPlan =
      latestOutcome?.viewedAt != null &&
      latestOutcome.viewedAt.getTime() >= latestPlan.updatedAt.getTime();
    if (!alreadyViewedCurrentPlan) {
      const viewedAt = new Date();
      try {
        await prisma.datePlanOutcomeResolution.upsert({
          where: {
            planId_userId: {
              planId: latestPlan.id,
              userId,
            },
          },
          update: {
            viewedAt,
          },
          create: {
            planId: latestPlan.id,
            userId,
            viewedAt,
          },
        });
      } catch (error) {
        if (isMissingDatePlanOutcomeResolutionTableError(error)) {
          throw new AppError(
            503,
            'outcome_resolution_unavailable',
            'Outcome check-ins are unavailable right now.',
            {
              reason: 'outcome_resolution_storage_unavailable',
            },
          );
        }
        throw error;
      }

      await ensurePlanMatchAuditEvent({
        actor,
        matchId: match.id,
        eventType: PLAN_OUTCOME_MATCH_EVENT_TYPES.viewed,
        after: buildPlanMatchAuditPayload({
          matchId: match.id,
          matchStatus: match.status,
          plan: latestPlan,
          memberId: userId,
        }) as Prisma.InputJsonValue,
        notes: `plan outcome viewed | matchId=${match.id} | planId=${latestPlan.id} | memberId=${userId} | planUpdatedAt=${latestPlan.updatedAt.toISOString()}`,
      });
    }

    let plan: ReturnType<typeof serializeDashboardPlanSummary> | null = null;
    try {
      plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanResponseTableError(error) ||
        isMissingDatePlanDayOfSignalTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingDatePlanNextStepTableError(error) ||
        isMissingFeedbackTableError(error)
      ) {
        throw new AppError(
          503,
          'outcome_resolution_unavailable',
          'Outcome check-ins are unavailable right now.',
          {
            reason: 'outcome_resolution_storage_unavailable',
          },
        );
      }
      throw error;
    }

    res.json({
      ok: true,
      plan,
    });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/outcome-resolution',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const payload = matchOutcomeResolutionSchema.parse(req.body);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match.');
    }

    const actor = `member:${userId}`;
    let latestPlan: {
      id: string;
      matchId: string | null;
      activity: string | null;
      venue: string | null;
      startsAt: Date | null;
      status: string | null;
      updatedAt: Date;
    } | null = null;
    let latestOutcome: {
      userId: string;
      viewedAt: Date | null;
      intent: string | null;
      respondedAt: Date | null;
    } | null = null;
    try {
      latestPlan = await loadLatestPlanRecordForMatch(match.id);
      if (latestPlan) {
        latestOutcome = await loadLatestPlanOutcomeResolutionForUser(latestPlan.id, userId);
      }
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error)
      ) {
        throw new AppError(
          503,
          'outcome_resolution_unavailable',
          'Outcome check-ins are unavailable right now.',
          {
            reason: 'outcome_resolution_storage_unavailable',
          },
        );
      }
      throw error;
    }

    if (!latestPlan) {
      throw new AppError(
        404,
        'plan_not_found',
        'A confirmed plan is required before you can save an outcome check-in.',
      );
    }

    const normalizedIntent = normalizeOutcomeResolutionIntent(payload.intent);
    if (!normalizedIntent) {
      throw new AppError(400, 'validation_error', 'Enter a valid outcome check-in.', {
        reason: 'invalid_outcome_resolution',
      });
    }

    const viewerState = serializeOutcomeResolutionState({
      matchStatus: match.status,
      hasPlan: true,
      planStatus: latestPlan.status,
      planStartsAt: latestPlan.startsAt,
      planUpdatedAt: latestPlan.updatedAt,
      outcome: latestOutcome
        ? {
            userId: latestOutcome.userId,
            viewedAt: latestOutcome.viewedAt,
            intent: normalizeOutcomeResolutionIntent(latestOutcome.intent),
            respondedAt: latestOutcome.respondedAt,
          }
        : null,
    });

    if (viewerState?.status === 'conversation_closed') {
      throw new AppError(
        409,
        'conversation_closed',
        'This conversation is closed, so the outcome loop is no longer active.',
      );
    }

    if (!viewerState || viewerState.status === 'no_outcome_resolution_needed') {
      throw new AppError(
        409,
        'outcome_resolution_not_ready',
        'Outcome check-ins open after the scheduled plan time passes on a live plan.',
      );
    }

    const currentIntent = normalizeOutcomeResolutionIntent(latestOutcome?.intent);
    const currentOutcomeStillLive =
      latestOutcome?.respondedAt != null &&
      latestOutcome.respondedAt.getTime() >= latestPlan.updatedAt.getTime();
    if (currentOutcomeStillLive && currentIntent === normalizedIntent) {
      const plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
      res.json({
        ok: true,
        plan,
      });
      return;
    }

    const respondedAt = new Date();
    const currentViewedStillLive =
      latestOutcome?.viewedAt != null &&
      latestOutcome.viewedAt.getTime() >= latestPlan.updatedAt.getTime();
    try {
      await prisma.datePlanOutcomeResolution.upsert({
        where: {
          planId_userId: {
            planId: latestPlan.id,
            userId,
          },
        },
        update: {
          viewedAt: currentViewedStillLive ? (latestOutcome?.viewedAt ?? respondedAt) : respondedAt,
          intent: normalizedIntent,
          respondedAt,
        },
        create: {
          planId: latestPlan.id,
          userId,
          viewedAt: respondedAt,
          intent: normalizedIntent,
          respondedAt,
        },
      });
    } catch (error) {
      if (isMissingDatePlanOutcomeResolutionTableError(error)) {
        throw new AppError(
          503,
          'outcome_resolution_unavailable',
          'Outcome check-ins are unavailable right now.',
          {
            reason: 'outcome_resolution_storage_unavailable',
          },
        );
      }
      throw error;
    }

    const baseAfter = buildPlanMatchAuditPayload({
      matchId: match.id,
      matchStatus: match.status,
      plan: latestPlan,
      memberId: userId,
      outcomeIntent: normalizedIntent,
    }) as Prisma.InputJsonValue;

    await prisma.adminAudit.create({
      data: {
        actor,
        action: PLAN_OUTCOME_MATCH_EVENT_TYPES.submitted,
        entityType: 'match',
        entityId: match.id,
        after: baseAfter,
        notes: `plan outcome submitted | matchId=${match.id} | planId=${latestPlan.id} | memberId=${userId} | intent=${normalizedIntent} | respondedAt=${respondedAt.toISOString()}`,
      },
    });

    const specificEventType =
      normalizedIntent === 'happened_and_interested'
        ? PLAN_OUTCOME_MATCH_EVENT_TYPES.secondDateInterested
        : normalizedIntent === 'happened_not_sure'
          ? PLAN_OUTCOME_MATCH_EVENT_TYPES.notSureYet
          : normalizedIntent === 'did_not_happen_need_recovery'
            ? PLAN_OUTCOME_MATCH_EVENT_TYPES.recoveryRequested
            : normalizedIntent === 'need_concierge_help'
              ? PLAN_OUTCOME_MATCH_EVENT_TYPES.helpRequested
              : normalizedIntent === 'felt_unsafe'
                ? PLAN_OUTCOME_MATCH_EVENT_TYPES.safetyFlagged
                : normalizedIntent === 'happened_not_continuing' ||
                    normalizedIntent === 'did_not_happen_not_continuing'
                  ? PLAN_OUTCOME_MATCH_EVENT_TYPES.gracefulClose
                  : null;
    if (specificEventType) {
      await prisma.adminAudit.create({
        data: {
          actor,
          action: specificEventType,
          entityType: 'match',
          entityId: match.id,
          after: baseAfter,
          notes: `plan outcome ${specificEventType} | matchId=${match.id} | planId=${latestPlan.id} | memberId=${userId} | intent=${normalizedIntent} | respondedAt=${respondedAt.toISOString()}`,
        },
      });
    }

    let plan: ReturnType<typeof serializeDashboardPlanSummary> | null = null;
    try {
      plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanResponseTableError(error) ||
        isMissingDatePlanDayOfSignalTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingFeedbackTableError(error)
      ) {
        throw new AppError(
          503,
          'outcome_resolution_unavailable',
          'Outcome check-ins are unavailable right now.',
          {
            reason: 'outcome_resolution_storage_unavailable',
          },
        );
      }
      throw error;
    }

    res.json({
      ok: true,
      plan,
    });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/next-step-viewed',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match.');
    }

    const actor = `member:${userId}`;
    let latestPlan: {
      id: string;
      matchId: string | null;
      activity: string | null;
      venue: string | null;
      startsAt: Date | null;
      status: string | null;
      updatedAt: Date;
    } | null = null;
    let nextSteps: Awaited<ReturnType<typeof loadLatestPlanNextSteps>> = [];
    let outcomes: Awaited<ReturnType<typeof loadLatestPlanOutcomes>> = [];
    let participantIds: string[] = [];
    try {
      latestPlan = await loadLatestPlanRecordForMatch(match.id);
      if (latestPlan) {
        [nextSteps, outcomes, participantIds] = await Promise.all([
          loadLatestPlanNextSteps(latestPlan.id),
          loadLatestPlanOutcomes(latestPlan.id),
          loadMatchParticipantIds(match.id),
        ]);
      }
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingDatePlanNextStepTableError(error)
      ) {
        throw new AppError(
          503,
          'next_step_unavailable',
          'Next-step guidance is unavailable right now.',
          {
            reason: 'next_step_storage_unavailable',
          },
        );
      }
      throw error;
    }

    if (!latestPlan) {
      throw new AppError(
        404,
        'plan_not_found',
        'A confirmed plan is required before you can save a next-step review.',
      );
    }

    const latestNextStep = nextSteps.find((entry) => entry.userId === userId) ?? null;
    const viewerState = serializeNextStepViewerState({
      matchStatus: match.status,
      hasPlan: true,
      planStatus: latestPlan.status,
      planStartsAt: latestPlan.startsAt,
      planUpdatedAt: latestPlan.updatedAt,
      participantIds,
      outcomes: outcomes.map((entry) => ({
        userId: entry.userId,
        viewedAt: entry.viewedAt,
        intent: normalizeOutcomeResolutionIntent(entry.intent),
        respondedAt: entry.respondedAt,
      })),
      nextSteps: nextSteps.map((entry) => ({
        userId: entry.userId,
        viewedAt: entry.viewedAt,
        intent: normalizeNextStepIntent(entry.intent),
        respondedAt: entry.respondedAt,
      })),
      viewerId: userId,
    });

    if (!viewerState) {
      throw new AppError(
        409,
        'next_step_not_ready',
        'Next-step guidance opens after the private outcome loop settles on a live plan.',
      );
    }

    if (!viewerState.needsReview && !viewerState.canRespond) {
      throw new AppError(
        409,
        'conversation_closed',
        'This conversation is closed, so the next-step loop is no longer active.',
      );
    }

    const alreadyViewedCurrentPlan =
      latestNextStep?.viewedAt != null &&
      latestNextStep.viewedAt.getTime() >= latestPlan.updatedAt.getTime();
    if (!alreadyViewedCurrentPlan) {
      const viewedAt = new Date();
      try {
        await prisma.datePlanNextStepDecision.upsert({
          where: {
            planId_userId: {
              planId: latestPlan.id,
              userId,
            },
          },
          update: {
            viewedAt,
          },
          create: {
            planId: latestPlan.id,
            userId,
            viewedAt,
          },
        });
      } catch (error) {
        if (isMissingDatePlanNextStepTableError(error)) {
          throw new AppError(
            503,
            'next_step_unavailable',
            'Next-step guidance is unavailable right now.',
            {
              reason: 'next_step_storage_unavailable',
            },
          );
        }
        throw error;
      }

      await ensurePlanMatchAuditEvent({
        actor,
        matchId: match.id,
        eventType: PLAN_NEXT_STEP_MATCH_EVENT_TYPES.viewed,
        after: buildPlanMatchAuditPayload({
          matchId: match.id,
          matchStatus: match.status,
          plan: latestPlan,
          memberId: userId,
        }) as Prisma.InputJsonValue,
        notes: `next-step viewed | matchId=${match.id} | planId=${latestPlan.id} | memberId=${userId} | planUpdatedAt=${latestPlan.updatedAt.toISOString()}`,
      });
    }

    let plan: ReturnType<typeof serializeDashboardPlanSummary> | null = null;
    try {
      plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanResponseTableError(error) ||
        isMissingDatePlanDayOfSignalTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingDatePlanNextStepTableError(error) ||
        isMissingFeedbackTableError(error)
      ) {
        throw new AppError(
          503,
          'next_step_unavailable',
          'Next-step guidance is unavailable right now.',
          {
            reason: 'next_step_storage_unavailable',
          },
        );
      }
      throw error;
    }

    res.json({
      ok: true,
      plan,
    });
  }),
);

dashboardRouter.post(
  '/matches/:matchId/next-step',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const params = matchProfileParamSchema.parse(req.params);
    const payload = matchNextStepSchema.parse(req.body);
    const match = await prisma.match.findUnique({
      where: { id: params.matchId },
      select: {
        id: true,
        status: true,
        a: true,
        b: true,
      },
    });
    if (!match) {
      throw new AppError(404, 'match_not_found', 'That match could not be found.');
    }
    if (match.a !== userId && match.b !== userId) {
      throw new AppError(403, 'forbidden', 'You do not have access to that match.');
    }

    const actor = `member:${userId}`;
    let latestPlan: {
      id: string;
      matchId: string | null;
      activity: string | null;
      venue: string | null;
      startsAt: Date | null;
      status: string | null;
      updatedAt: Date;
    } | null = null;
    let nextSteps: Awaited<ReturnType<typeof loadLatestPlanNextSteps>> = [];
    let outcomes: Awaited<ReturnType<typeof loadLatestPlanOutcomes>> = [];
    let participantIds: string[] = [];
    try {
      latestPlan = await loadLatestPlanRecordForMatch(match.id);
      if (latestPlan) {
        [nextSteps, outcomes, participantIds] = await Promise.all([
          loadLatestPlanNextSteps(latestPlan.id),
          loadLatestPlanOutcomes(latestPlan.id),
          loadMatchParticipantIds(match.id),
        ]);
      }
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingDatePlanNextStepTableError(error)
      ) {
        throw new AppError(
          503,
          'next_step_unavailable',
          'Next-step guidance is unavailable right now.',
          {
            reason: 'next_step_storage_unavailable',
          },
        );
      }
      throw error;
    }

    if (!latestPlan) {
      throw new AppError(
        404,
        'plan_not_found',
        'A confirmed plan is required before you can save a next-step choice.',
      );
    }

    const normalizedIntent = normalizeNextStepIntent(payload.intent);
    if (!normalizedIntent) {
      throw new AppError(400, 'validation_error', 'Enter a valid next-step choice.', {
        reason: 'invalid_next_step_intent',
      });
    }

    const latestNextStep = nextSteps.find((entry) => entry.userId === userId) ?? null;
    const viewerState = serializeNextStepViewerState({
      matchStatus: match.status,
      hasPlan: true,
      planStatus: latestPlan.status,
      planStartsAt: latestPlan.startsAt,
      planUpdatedAt: latestPlan.updatedAt,
      participantIds,
      outcomes: outcomes.map((entry) => ({
        userId: entry.userId,
        viewedAt: entry.viewedAt,
        intent: normalizeOutcomeResolutionIntent(entry.intent),
        respondedAt: entry.respondedAt,
      })),
      nextSteps: nextSteps.map((entry) => ({
        userId: entry.userId,
        viewedAt: entry.viewedAt,
        intent: normalizeNextStepIntent(entry.intent),
        respondedAt: entry.respondedAt,
      })),
      viewerId: userId,
    });

    if (!viewerState) {
      throw new AppError(
        409,
        'next_step_not_ready',
        'Next-step guidance opens after the private outcome loop settles on a live plan.',
      );
    }

    if (!viewerState.needsReview && !viewerState.canRespond) {
      throw new AppError(
        409,
        'conversation_closed',
        'This conversation is closed, so the next-step loop is no longer active.',
      );
    }

    if (viewerState.needsReview) {
      throw new AppError(
        409,
        'next_step_review_required',
        'Review the private next-step guidance first so your choice stays tied to the current plan version.',
      );
    }

    const currentIntent = normalizeNextStepIntent(latestNextStep?.intent);
    const currentNextStepStillLive =
      latestNextStep?.respondedAt != null &&
      latestNextStep.respondedAt.getTime() >= latestPlan.updatedAt.getTime();
    if (currentNextStepStillLive && currentIntent === normalizedIntent) {
      const plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
      res.json({
        ok: true,
        plan,
      });
      return;
    }

    const respondedAt = new Date();
    const currentViewedStillLive =
      latestNextStep?.viewedAt != null &&
      latestNextStep.viewedAt.getTime() >= latestPlan.updatedAt.getTime();
    try {
      await prisma.datePlanNextStepDecision.upsert({
        where: {
          planId_userId: {
            planId: latestPlan.id,
            userId,
          },
        },
        update: {
          viewedAt: currentViewedStillLive
            ? (latestNextStep?.viewedAt ?? respondedAt)
            : respondedAt,
          intent: normalizedIntent,
          respondedAt,
        },
        create: {
          planId: latestPlan.id,
          userId,
          viewedAt: respondedAt,
          intent: normalizedIntent,
          respondedAt,
        },
      });
    } catch (error) {
      if (isMissingDatePlanNextStepTableError(error)) {
        throw new AppError(
          503,
          'next_step_unavailable',
          'Next-step guidance is unavailable right now.',
          {
            reason: 'next_step_storage_unavailable',
          },
        );
      }
      throw error;
    }

    const baseAfter = buildPlanMatchAuditPayload({
      matchId: match.id,
      matchStatus: match.status,
      plan: latestPlan,
      memberId: userId,
      nextStepIntent: normalizedIntent,
    }) as Prisma.InputJsonValue;

    await prisma.adminAudit.create({
      data: {
        actor,
        action: PLAN_NEXT_STEP_MATCH_EVENT_TYPES.submitted,
        entityType: 'match',
        entityId: match.id,
        after: baseAfter,
        notes: `next-step submitted | matchId=${match.id} | planId=${latestPlan.id} | memberId=${userId} | intent=${normalizedIntent} | respondedAt=${respondedAt.toISOString()}`,
      },
    });

    const specificEventType =
      normalizedIntent === 'help_me_plan_second_date'
        ? PLAN_NEXT_STEP_MATCH_EVENT_TYPES.secondDateHelpRequested
        : normalizedIntent === 'i_want_more_chat_first'
          ? PLAN_NEXT_STEP_MATCH_EVENT_TYPES.keepLightSelected
          : normalizedIntent === 'not_ready_yet'
            ? PLAN_NEXT_STEP_MATCH_EVENT_TYPES.moreTimeSelected
            : normalizedIntent === 'help_me_close_kindly'
              ? PLAN_NEXT_STEP_MATCH_EVENT_TYPES.closureHelpRequested
              : normalizedIntent === 'i_need_concierge_help'
                ? PLAN_NEXT_STEP_MATCH_EVENT_TYPES.conciergeHelpRequested
                : null;
    if (specificEventType) {
      await prisma.adminAudit.create({
        data: {
          actor,
          action: specificEventType,
          entityType: 'match',
          entityId: match.id,
          after: baseAfter,
          notes: `next-step ${specificEventType} | matchId=${match.id} | planId=${latestPlan.id} | memberId=${userId} | intent=${normalizedIntent} | respondedAt=${respondedAt.toISOString()}`,
        },
      });
    }

    let plan: ReturnType<typeof serializeDashboardPlanSummary> | null = null;
    try {
      plan = await serializeLatestPlanForUser({
        matchId: match.id,
        userId,
        matchStatus: match.status,
      });
    } catch (error) {
      if (
        isMissingDatePlanTableError(error) ||
        isMissingDatePlanResponseTableError(error) ||
        isMissingDatePlanDayOfSignalTableError(error) ||
        isMissingDatePlanOutcomeResolutionTableError(error) ||
        isMissingDatePlanNextStepTableError(error) ||
        isMissingFeedbackTableError(error)
      ) {
        throw new AppError(
          503,
          'next_step_unavailable',
          'Next-step guidance is unavailable right now.',
          {
            reason: 'next_step_storage_unavailable',
          },
        );
      }
      throw error;
    }

    res.json({
      ok: true,
      plan,
    });
  }),
);

dashboardRouter.get(
  '/god-mode',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }
    const enabled = await isGodModeRequest(req);
    if (!enabled) {
      res.json({
        ok: true,
        enabled: false,
        tier: null,
      });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        planStatus: true,
        membershipActiveUntil: true,
        membershipSource: true,
        paypalSubscriptionId: true,
      },
    });
    if (!user) {
      throw new AppError(404, 'not_found');
    }

    const tier = resolveMembershipTier({
      planStatus: user.planStatus,
      membershipActiveUntil: user.membershipActiveUntil,
      membershipSource: user.membershipSource,
      paypalPlanId: user.paypalSubscriptionId ?? null,
    });
    res.json({
      ok: true,
      enabled: true,
      tier: formatTierLabel(tier),
    });
  }),
);

dashboardRouter.post(
  '/god-mode/tier',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }
    if (!(await isGodModeRequest(req))) {
      throw new AppError(403, 'forbidden', 'God mode is not enabled for this account.', {
        reason: 'god_mode_not_enabled',
      });
    }
    const payload = godModeTierSchema.parse(req.body);
    const now = new Date();
    const tierPatch = buildGodModeTierPatch(payload.tier);

    await prisma.user.update({
      where: { id: userId },
      data: {
        ...tierPatch,
        intakeComplete: true,
        phoneVerified: true,
        phoneVerifiedAt: now,
        selfieStatus: 'approved',
        selfieReviewReason: 'manual_approved',
        selfieLastCheckedAt: now,
        launchMode: 'IN_PILOT',
        launchCheckedAt: now,
      },
    });

    res.json({
      ok: true,
      enabled: true,
      tier: payload.tier,
    });
  }),
);

dashboardRouter.post(
  '/god-mode/seed-demo-matches',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }
    if (!(await isGodModeRequest(req))) {
      throw new AppError(403, 'forbidden', 'God mode is not enabled for this account.', {
        reason: 'god_mode_not_enabled',
      });
    }

    const matches = await seedDemoMatchesForUser(userId);
    res.json({
      ok: true,
      seeded: true,
      matchCount: matches.length,
      matches,
    });
  }),
);

dashboardRouter.get(
  '/profile',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        planStatus: true,
        membershipActiveUntil: true,
        membershipSource: true,
        paypalSubscriptionId: true,
        profile: {
          select: {
            displayName: true,
            bio: true,
            photos: true,
          },
        },
        valuesMap: {
          select: {
            map: true,
          },
        },
      },
    });

    if (!user || !user.profile) {
      throw new AppError(404, 'profile_not_found');
    }

    const tier = resolveMembershipTier({
      planStatus: user.planStatus,
      membershipActiveUntil: user.membershipActiveUntil,
      membershipSource: user.membershipSource,
      paypalPlanId: user.paypalSubscriptionId ?? null,
    });
    const tierLabel = formatTierLabel(tier);

    const mapValue = asRecord(user.valuesMap?.map);
    const requestOrigin = resolveRequestOrigin(req);
    res.json({
      ok: true,
      profile: await buildProfileResponse({
        requestOrigin,
        email: user.email,
        profile: user.profile,
        valuesMap: mapValue,
        tierLabel,
      }),
    });
  }),
);

dashboardRouter.patch(
  '/profile',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const payload = quickProfileUpdateSchema.parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
    await lockMemberSettings(tx, userId);
    const existing = await tx.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        planStatus: true,
        membershipActiveUntil: true,
        membershipSource: true,
        paypalSubscriptionId: true,
        profile: {
          select: {
            userId: true,
            displayName: true,
            bio: true,
            photos: true,
          },
        },
        valuesMap: {
          select: {
            map: true,
          },
        },
      },
    });

    if (!existing || !existing.profile) {
      throw new AppError(404, 'profile_not_found');
    }

    const profileUpdateData: { displayName?: string; bio?: string | null } = {};
    if (payload.displayName !== undefined) {
      profileUpdateData.displayName = payload.displayName;
    }
    if (payload.bio !== undefined) {
      profileUpdateData.bio = payload.bio ? payload.bio.trim() : null;
    }

    const nextMap = asRecord(existing.valuesMap?.map);
    if (payload.pronouns !== undefined) nextMap.pronouns = payload.pronouns;
    if (payload.city !== undefined) nextMap.city = payload.city;
    if (payload.state !== undefined) nextMap.state = payload.state;
    if (payload.headline !== undefined) nextMap.headline = payload.headline;
    if (payload.lookingFor !== undefined) nextMap.looking_for = payload.lookingFor;

      if (Object.keys(profileUpdateData).length) {
        await tx.profile.update({
          where: { userId },
          data: profileUpdateData,
        });
      }

      if (existing.valuesMap) {
        await tx.valuesMap.update({
          where: { userId },
          data: { map: nextMap as any },
        });
      } else {
        await tx.valuesMap.create({
          data: {
            userId,
            map: nextMap as any,
          },
        });
      }

    return tx.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        planStatus: true,
        membershipActiveUntil: true,
        membershipSource: true,
        paypalSubscriptionId: true,
        profile: {
          select: {
            displayName: true,
            bio: true,
            photos: true,
          },
        },
        valuesMap: {
          select: {
            map: true,
          },
        },
      },
    });

    });

    if (!updated || !updated.profile) {
      throw new AppError(404, 'profile_not_found');
    }

    const tier = resolveMembershipTier({
      planStatus: updated.planStatus,
      membershipActiveUntil: updated.membershipActiveUntil,
      membershipSource: updated.membershipSource,
      paypalPlanId: updated.paypalSubscriptionId ?? null,
    });
    const tierLabel = formatTierLabel(tier);
    const requestOrigin = resolveRequestOrigin(req);

    res.json({
      ok: true,
      profile: await buildProfileResponse({
        requestOrigin,
        email: updated.email,
        profile: updated.profile,
        valuesMap: asRecord(updated.valuesMap?.map),
        tierLabel,
      }),
    });
  }),
);

dashboardRouter.get(
  '/profile/photos',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        planStatus: true,
        membershipActiveUntil: true,
        membershipSource: true,
        paypalSubscriptionId: true,
        profile: {
          select: {
            photos: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError(401, 'unauthorized');
    }

    const tier = resolveMembershipTier({
      planStatus: user.planStatus,
      membershipActiveUntil: user.membershipActiveUntil,
      membershipSource: user.membershipSource,
      paypalPlanId: user.paypalSubscriptionId ?? null,
    });
    const tierLabel = formatTierLabel(tier);
    const requestOrigin = resolveRequestOrigin(req);
    const photoLimit = getProfilePhotoLimit(tierLabel);
    const storedPhotos = asProfilePhotos(user.profile?.photos);
    let filteredStoredPhotos = await filterStoredPhotoKeysByResolvable(storedPhotos);
    if (filteredStoredPhotos.length !== storedPhotos.length) {
      const missing = new Set(storedPhotos.filter((photo) => !filteredStoredPhotos.includes(photo)));
      filteredStoredPhotos = await updateProfilePhotos(userId, async (current) =>
        current.filter((photo) => !missing.has(photo)));
    }
    const entries = await resolveProfilePhotoEntries(filteredStoredPhotos, requestOrigin);
    const photos = entries.slice(0, photoLimit).map((entry) => entry.url);

    res.json({
      ok: true,
      photos,
      photoIds: entries.slice(0, photoLimit).map((entry) => entry.id),
      limit: photoLimit,
      remaining: Math.max(0, photoLimit - entries.length),
      tier: tierLabel,
    });
  }),
);

dashboardRouter.post(
  '/profile/photos',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const parsed = profilePhotoCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, 'validation_error', 'Enter a valid photo URL.', {
        reason: 'invalid_photo_url',
        fields: { url: ['Enter a valid photo URL.'] },
      });
    }
    const normalizedUrl = normalizeProfilePhotoUrl(parsed.data.url);
    if (!normalizedUrl) {
      throw new AppError(400, 'validation_error', 'Enter a valid photo URL.', {
        reason: 'invalid_photo_url',
        fields: { url: ['Enter a valid photo URL.'] },
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        planStatus: true,
        membershipActiveUntil: true,
        membershipSource: true,
        paypalSubscriptionId: true,
        profile: {
          select: {
            photos: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError(401, 'unauthorized');
    }

    const tier = resolveMembershipTier({
      planStatus: user.planStatus,
      membershipActiveUntil: user.membershipActiveUntil,
      membershipSource: user.membershipSource,
      paypalPlanId: user.paypalSubscriptionId ?? null,
    });
    const tierLabel = formatTierLabel(tier);
    const requestOrigin = resolveRequestOrigin(req);
    const photoLimit = getProfilePhotoLimit(tierLabel);
    if (!user.profile) await ensureIntakePhotoProfile(userId);
    const nextPhotos = await updateProfilePhotos(userId, async (current) => {
      const photos = await filterStoredPhotoKeysByResolvable(current);
      if (photos.includes(normalizedUrl) ||
          (await resolvePhotoUrlsForResponse(photos, requestOrigin)).includes(normalizedUrl)) return photos;
      assertProfilePhotoCapacity((await resolveProfilePhotoEntries(photos, requestOrigin)).length, photoLimit, tierLabel);
      return [...photos, normalizedUrl];
    });
    const resolvedEntries = await resolveProfilePhotoEntries(nextPhotos, requestOrigin, true);
    const resolvedPhotos = resolvedEntries.map((entry) => entry.url);

    res.json({
      ok: true,
      photos: resolvedPhotos,
      photoIds: resolvedEntries.map((entry) => entry.id),
      limit: photoLimit,
      remaining: Math.max(0, photoLimit - resolvedPhotos.length),
      tier: tierLabel,
    });
  }),
);

dashboardRouter.post(
  '/profile/photos/upload',
  handleProfilePhotoUpload,
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const rawFile = (req as { file?: Express.Multer.File }).file;
    if (!rawFile) {
      throw new AppError(400, 'validation_error', 'Upload a photo to continue.', {
        reason: 'photo_required',
        fields: { file: ['Upload a photo to continue.'] },
      });
    }

    const file = await normalizeProfilePhotoUpload(rawFile);
    if (!file) {
      throw new AppError(400, 'validation_error', 'Upload a JPG, PNG, WEBP, HEIC, or HEIF image.', {
        reason: 'invalid_photo_type',
        fields: { file: ['Upload a JPG, PNG, WEBP, HEIC, or HEIF image.'] },
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        planStatus: true,
        membershipActiveUntil: true,
        membershipSource: true,
        paypalSubscriptionId: true,
        profile: {
          select: {
            photos: true,
          },
        },
      },
    });

    if (!user) {
      throw new AppError(401, 'unauthorized');
    }

    const tier = resolveMembershipTier({
      planStatus: user.planStatus,
      membershipActiveUntil: user.membershipActiveUntil,
      membershipSource: user.membershipSource,
      paypalPlanId: user.paypalSubscriptionId ?? null,
    });
    const tierLabel = formatTierLabel(tier);
    const requestOrigin = resolveRequestOrigin(req);
    const photoLimit = getProfilePhotoLimit(tierLabel);
    if (!user.profile) await ensureIntakePhotoProfile(userId);
    const photos = await filterStoredPhotoKeysByResolvable(asProfilePhotos(user.profile?.photos));
    assertProfilePhotoCapacity((await resolveProfilePhotoEntries(photos, requestOrigin)).length, photoLimit, tierLabel);

    const storedKey = createProfilePhotoStorageKey(userId, file);
    // Reserve quota and commit recovery state before a provider can create bytes.
    await updateProfilePhotos(userId, async (current, tx) => {
      const photos = await filterStoredPhotoKeysByResolvable(current);
      const unresolved = await tx.profilePhotoUpload.findMany({ where: { userId, cleanupRequired: true } });
      if (unresolved.length) throw new Error('Profile photo cleanup required before uploading.');
      const pendingCount = await tx.profilePhotoUpload.count({ where: { userId } });
      assertProfilePhotoCapacity((await resolveProfilePhotoEntries(photos, requestOrigin)).length + pendingCount, photoLimit, tierLabel);
      await tx.profilePhotoUpload.create({ data: { userId, storageKey: storedKey } });
      return photos;
    });
    let nextPhotos: string[];
    try {
      nextPhotos = await updateProfilePhotos(userId, async (current, tx) => {
        const reservation = await tx.profilePhotoUpload.findUnique({ where: { storageKey: storedKey } });
        if (!reservation || reservation.userId !== userId) {
          throw new AppError(409, 'photo_upload_expired', 'Please retry this photo upload.');
        }
        const unresolved = await tx.profilePhotoUpload.findMany({ where: { userId, cleanupRequired: true } });
        if (unresolved.length) throw new Error('Profile photo cleanup required before uploading.');
        const latest = await filterStoredPhotoKeysByResolvable(current);
        assertProfilePhotoCapacity((await resolveProfilePhotoEntries(latest, requestOrigin)).length, photoLimit, tierLabel);
        try { await uploadProfilePhoto(userId, file, storedKey); }
        catch {
          throw new AppError(503, 'photo_upload_failed', 'Could not upload photo right now. Try again.', {
            reason: 'photo_upload_failed', retryable: true,
          });
        }
        return [...latest, storedKey];
      }, (tx) => tx.profilePhotoUpload.delete({ where: { storageKey: storedKey } }));
    } catch (error) {
      // Re-read under the same lock before compensation: a commit response can be lost.
      // If DB or provider cleanup fails, the committed reservation survives for retry/purge.
      try {
        await prisma.profilePhotoUpload.updateMany({ where: { storageKey: storedKey, userId }, data: { cleanupRequired: true } });
        await updateProfilePhotos(userId, async (current) => current);
      } catch { console.error('[profile-photo] upload cleanup requires retry'); }
      throw error;
    }
    const resolvedEntries = await resolveProfilePhotoEntries(nextPhotos, requestOrigin, true);
    const resolvedPhotos = resolvedEntries.map((entry) => entry.url);

    res.json({
      ok: true,
      photos: resolvedPhotos,
      photoIds: resolvedEntries.map((entry) => entry.id),
      limit: photoLimit,
      remaining: Math.max(0, photoLimit - resolvedPhotos.length),
      tier: tierLabel,
    });
  }),
);

dashboardRouter.delete(
  '/profile/photos/:index',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const parsed = profilePhotoDeleteParamSchema.safeParse(req.params);
    if (!parsed.success) {
      throw new AppError(400, 'validation_error', 'Invalid photo selection.', {
        reason: 'invalid_photo_index',
      });
    }
    const index = parsed.data.index;
    const photoId = z.string().trim().min(1).max(128).safeParse(req.body?.photoId);
    if (!photoId.success) {
      throw new AppError(400, 'validation_error', 'Photo identity is required.', {
        reason: 'photo_id_required',
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        planStatus: true,
        membershipActiveUntil: true,
        membershipSource: true,
        paypalSubscriptionId: true,
        profile: {
          select: {
            photos: true,
          },
        },
      },
    });

    if (!user || !user.profile) {
      throw new AppError(404, 'profile_not_found');
    }

    const tier = resolveMembershipTier({
      planStatus: user.planStatus,
      membershipActiveUntil: user.membershipActiveUntil,
      membershipSource: user.membershipSource,
      paypalPlanId: user.paypalSubscriptionId ?? null,
    });
    const tierLabel = formatTierLabel(tier);
    const requestOrigin = resolveRequestOrigin(req);
    const photoLimit = getProfilePhotoLimit(tierLabel);
    let selected: ProfilePhotoEntry;
    let availablePhotos: string[];
    const nextPhotos = await updateProfilePhotos(userId, async () => {
      for (const photo of selected.references) {
        const key = normalizeProfilePhotoStorageKey(photo);
        if (key) await deleteProfilePhoto(userId, key);
      }
      return availablePhotos.filter((photo) => !selected.references.includes(photo));
    }, undefined, async (current) => {
      availablePhotos = await filterStoredPhotoKeysByResolvable(current);
      const entries = await resolveProfilePhotoEntries(availablePhotos, requestOrigin);
      const entry = entries[index];
      if (entry?.id !== photoId.data) {
        throw new AppError(409, 'photo_selection_stale', 'Your photos changed. Check and try again.', {
          reason: 'photo_selection_stale',
          photos: entries.map((photo) => photo.url),
          photoIds: entries.map((photo) => photo.id),
          limit: photoLimit, remaining: Math.max(0, photoLimit - entries.length), tier: tierLabel,
        });
      }
      selected = entry;
    });
    const resolvedEntries = await resolveProfilePhotoEntries(nextPhotos, requestOrigin, true);
    const resolvedPhotos = resolvedEntries.map((entry) => entry.url);

    res.json({
      ok: true,
      photos: resolvedPhotos,
      photoIds: resolvedEntries.map((entry) => entry.id),
      limit: photoLimit,
      remaining: Math.max(0, photoLimit - resolvedPhotos.length),
      tier: tierLabel,
    });
  }),
);

dashboardRouter.get(
  '/chemistry',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }

    const state = await getChemistryState(userId);
    const requestOrigin = resolveRequestOrigin(req);
    const availablePhotos = await resolveChemistryPhotoOptionsForResponse(
      state.availablePhotos,
      requestOrigin,
    );
    const latestScanSession = chemistryEnabled()
      ? await prisma.chemistryScanSession.findFirst({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          select: {
            token: true,
            status: true,
            expiresAt: true,
            createdAt: true,
            uploadedCount: true,
          },
        })
      : null;
    const scanLinks = latestScanSession
      ? buildChemistryScanLinks(req, latestScanSession.token)
      : null;
    res.json({
      ok: true,
      chemistry: {
        ...serializeChemistryStateForDashboard(state),
        availablePhotos,
        scan: latestScanSession
          ? {
              status: latestScanSession.status,
              createdAt: latestScanSession.createdAt.toISOString(),
              expiresAt: latestScanSession.expiresAt.toISOString(),
              uploadedCount: latestScanSession.uploadedCount,
              mobileDeepLink: scanLinks?.mobileDeepLink ?? null,
              mobileWebLink: scanLinks?.mobileWebLink ?? null,
              sessionTtlMinutes: chemistryScanSessionTtlMinutes(),
            }
          : {
              status: 'not_started',
              createdAt: null,
              expiresAt: null,
              uploadedCount: 0,
              mobileDeepLink: null,
              mobileWebLink: null,
              sessionTtlMinutes: chemistryScanSessionTtlMinutes(),
            },
      },
    });
  }),
);

dashboardRouter.post(
  '/chemistry/mobile-session',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }
    if (!chemistryEnabled()) {
      throw new AppError(503, 'chemistry_unavailable', 'Chemistry is currently disabled.', {
        reason: 'chemistry_disabled',
      });
    }

    let session: Awaited<ReturnType<typeof createChemistryScanSession>>;
    try {
      if (chemistryV2Enabled()) {
        const parsed = chemistrySessionCreateSchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw new AppError(
            400,
            'validation_error',
            'Update your Chemistry selections before starting scan.',
            {
              reason: 'invalid_chemistry_selection',
              fields: parsed.error.flatten().fieldErrors,
            },
          );
        }
        session = await createChemistryScanSession(
          userId,
          parsed.data as ChemistrySessionCreateInput,
        );
      } else {
        session = await createChemistryScanSession(userId);
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (reason === 'chemistry_selected_photos_required') {
        throw new AppError(
          400,
          'validation_error',
          'Choose at least one profile photo for Chemistry.',
          {
            reason,
            fields: { selectedPhotoIds: ['Choose at least one profile photo for Chemistry.'] },
          },
        );
      }
      if (reason === 'chemistry_modules_required') {
        throw new AppError(400, 'validation_error', 'Choose at least one Chemistry module.', {
          reason,
          fields: { modules: ['Choose at least one Chemistry module.'] },
        });
      }
      if (reason === 'chemistry_body_consent_required') {
        throw new AppError(
          400,
          'validation_error',
          'Body presentation requires separate consent.',
          {
            reason,
            fields: { bodyPresentationConfirmed: ['Body presentation requires separate consent.'] },
          },
        );
      }
      throw error;
    }
    const links = buildChemistryScanLinks(req, session.token);
    res.status(201).json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      mobileDeepLink: links.mobileDeepLink,
      mobileWebLink: links.mobileWebLink,
      sessionTtlMinutes: chemistryScanSessionTtlMinutes(),
      consent: session.consent,
    });
  }),
);

dashboardRouter.delete(
  '/chemistry',
  asyncHandler(async (req, res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }
    if (!chemistryEnabled()) {
      throw new AppError(503, 'chemistry_unavailable', 'Chemistry is currently disabled.', {
        reason: 'chemistry_disabled',
      });
    }
    await resetChemistryArtifacts(userId);
    res.json({ ok: true, reset: true });
  }),
);

dashboardRouter.post(
  '/chemistry/photos/upload',
  asyncHandler(async (req, _res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }
    if (!chemistryEnabled()) {
      throw new AppError(503, 'chemistry_unavailable', 'Chemistry is currently disabled.', {
        reason: 'chemistry_disabled',
      });
    }
    throw new AppError(
      410,
      'chemistry_mobile_scan_required',
      'Chemistry runs through the phone camera-roll scan only. Start from Enable on your phone.',
      { reason: 'chemistry_mobile_scan_required' },
    );
  }),
);

dashboardRouter.post(
  '/chemistry/process',
  asyncHandler(async (req, _res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }
    if (!chemistryEnabled()) {
      throw new AppError(503, 'chemistry_unavailable', 'Chemistry is currently disabled.', {
        reason: 'chemistry_disabled',
      });
    }
    throw new AppError(
      410,
      'chemistry_mobile_scan_required',
      'Chemistry processing starts automatically from mobile scan sessions.',
      { reason: 'chemistry_mobile_scan_required' },
    );
  }),
);

dashboardRouter.patch(
  '/chemistry/tags',
  asyncHandler(async (req, _res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }
    if (!chemistryEnabled()) {
      throw new AppError(503, 'chemistry_unavailable', 'Chemistry is currently disabled.', {
        reason: 'chemistry_disabled',
      });
    }
    throw new AppError(
      410,
      'chemistry_auto_only',
      'Chemistry tags are generated automatically from your mobile scan and can’t be edited manually.',
      { reason: 'chemistry_auto_only' },
    );
  }),
);

dashboardRouter.delete(
  '/chemistry/photos/:photoId',
  asyncHandler(async (req, _res) => {
    const userId = req.user?.id;
    if (!userId) {
      throw new AppError(401, 'unauthorized');
    }
    if (!chemistryEnabled()) {
      throw new AppError(503, 'chemistry_unavailable', 'Chemistry is currently disabled.', {
        reason: 'chemistry_disabled',
      });
    }
    throw new AppError(
      410,
      'chemistry_mobile_scan_required',
      'Chemistry upload artifacts are managed by scan session retention and account deletion controls.',
      { reason: 'chemistry_mobile_scan_required' },
    );
  }),
);

// A complete member-owned connection list; the dashboard remains a compact preview.
dashboardRouter.get('/connections', asyncHandler(async (req, res) => {
  const parsed = z.object({ limit: z.coerce.number().int().min(1).max(50).default(20), before: z.string().max(300).optional(), search: z.string().trim().max(80).optional(), matchId: z.string().uuid().optional() }).safeParse(req.query);
  if (!parsed.success) throw new AppError(400, 'INVALID_QUERY', 'Please refresh your connections.');
  const { limit, before, search, matchId } = parsed.data, userId = req.user!.id;
  const excluded = await excludedMemberIds(userId);
  const rows = await prisma.match.findMany({
    where: { ...(matchId ? { id: matchId } : {}), OR: [{ a: userId }, { b: userId }], AND: [
      { a: { notIn: excluded } }, { b: { notIn: excluded } },
      { a: { not: null } }, { b: { not: null } }, beforeCursor(decodeHistoryCursor(before)),
      ...(search ? [{ OR: [{ a: userId, userB: { profile: { displayName: { contains: search, mode: 'insensitive' as const } } } }, { b: userId, userA: { profile: { displayName: { contains: search, mode: 'insensitive' as const } } } }] }] : []),
    ] },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit + 1,
    include: {
      userA: { select: { profile: { select: { displayName: true, photos: true } } } },
      userB: { select: { profile: { select: { displayName: true, photos: true } } } },
      messages: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 },
      readStates: { where: { userId } },
    },
  });
  const page = rows.slice(0, limit);
  const [plans, intros] = await Promise.all([loadLatestDashboardPlans(page, userId), loadLatestDashboardWarmIntroPackets(page, userId)]);
  const items = await Promise.all(page.map(async match => {
    const partner = match.a === userId ? match.userB : match.userA, last = match.messages[0];
    return {
      matchId: match.id, partnerId: match.a === userId ? match.b : match.a,
      partnerName: partner?.profile?.displayName?.trim() || 'Your connection', status: match.status || 'unknown',
      photos: await resolvePhotoUrlsForResponse(asProfilePhotos(partner?.profile?.photos), resolveRequestOrigin(req)),
      introWindowClosed: Boolean(match.closesAt && match.closesAt <= new Date() && !last),
      unread: Boolean(last && last.senderId !== userId && (!match.readStates[0] || last.createdAt > match.readStates[0].readThroughAt)),
      warmIntro: intros.get(match.id) ?? null, plan: plans.get(match.id) ?? null,
      lastMessage: last ? { id: last.id, text: last.body, createdAt: last.createdAt.toISOString(), isYou: last.senderId === userId } : null,
    };
  }));
  res.json({ connections: items, nextCursor: rows.length > limit && page.length ? encodeHistoryCursor(page[page.length - 1]) : null });
}));

dashboardRouter.post('/matches/:matchId/read', asyncHandler(async (req, res) => {
  const matchId = z.string().uuid().safeParse(req.params.matchId), messageId = z.string().uuid().safeParse(req.body.messageId), userId = req.user!.id;
  if (!matchId.success || !messageId.success) throw new AppError(400, 'INVALID_MESSAGE');
  const match = await prisma.match.findFirst({ where: { id: matchId.data, OR: [{ a: userId }, { b: userId }] } });
  if (!match) throw new AppError(404, 'MATCH_UNAVAILABLE');
  const message = await prisma.matchMessage.findFirst({ where: { id: messageId.data, matchId: match.id } });
  if (!message) throw new AppError(404, 'MESSAGE_UNAVAILABLE');
  await prisma.$transaction(async tx => {
    await tx.$executeRaw`INSERT INTO match_read_states (user_id, match_id, read_through_at) VALUES (${userId}::uuid, ${match.id}::uuid, (${message.createdAt.toISOString()}::timestamptz AT TIME ZONE 'UTC')) ON CONFLICT (user_id, match_id) DO UPDATE SET read_through_at = GREATEST(match_read_states.read_through_at, EXCLUDED.read_through_at)`;
    if (mobileEnabled()) await recordMobileEvent(tx, { userId, matchId: match.id, kind: 'sync', dedupeKey: `read:${match.id}:${message.id}` });
  });
  res.json({ ok: true });
}));
