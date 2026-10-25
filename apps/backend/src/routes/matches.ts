import { AppError } from '../middleware/errors';
import { encodeHistoryCursor, decodeHistoryCursor, beforeCursor } from '../services/historyCursor';
import { excludedMemberIds, memberPairIsBlocked, lockMemberPair } from "../services/memberBlocks";
import { Router } from "express";
import { z } from "zod";

import { CANDIDATES, type Candidate } from "../data/candidates";
import { whyThisCouldWork, firstMessageOpeners, draftIntroPlan } from "../ai/openai";
import { DEFAULTS } from "../config/defaults";
import {
  getMatchRankingExperimentKey,
  chemistryV2MatchRankingEnabled,
  getRiskEngineMode,
  rcfaEnabled,
  rcfaExplanationsEnabled,
  rcfaMatchRankingEnabled
} from "../config/flags";
import { requireHighTrust } from "../middleware/requireLaunchGate";
import { requireBasicIdentity } from "../middleware/requireBasicIdentity";
import { requireFaceCheck } from "../middleware/requireFaceCheck";
import { validate } from "../middleware/validate";
import { matchQuerySchema, type MatchQueryInput } from "../schemas/match";
import { prisma } from "../db/prisma";
import { loadCandidateSnapshots } from "../match/candidateRepository";
import { getRankerForVariant, type RankerContext } from "../match/rankers";
import type { CandidateSnapshot, MatchContext } from "../match/matchingEngine";
import { extractDomains, scoreSolicitation } from "../policy/solicitationScore";
import { abuseGuardrailsEnabled } from "../services/abuseSignalService";
import { emitMatchChatOpened, emitMatchCreated, emitMessageReceived } from "../services/domainEvents";
import {
  recordExperimentExposure,
  resolveExperimentContext
} from "../services/experimentService";
import { getUserMatchBehaviorMetrics } from "../services/matchOperatingMetrics";
import { recordMatchRankingOutcomeForUsers } from "../services/matchOutcomeTracking";
import {
  applySolicitationStrike,
  applyVisibilityThrottle,
  buildSolicitationContext,
  getSolicitationCooldown,
  recordModerationSignal,
  shouldThrottle,
  shouldWarn
} from "../services/solicitationGuardrails";
import { buildCompatibilityVector } from "../services/rcfa/compatibility";
import { isMembershipActive } from "../services/membershipService";
import { resolveMembershipTier, type MembershipTier } from "../services/membershipTier";
import { chemistryDropCount } from "../services/chemistry";
import {
  buildChemistryRerankDecision,
  buildChemistryRerankMemberSummary,
  CHEMISTRY_RERANK_EXPERIMENT_KEY,
} from "../services/chemistryRerank";
import { isUuidLike } from "../lib/isUuidLike";
import { experimentVariantEnablesRcfaRanking } from "../services/matchRankingRollout";
import {
  buildRelationshipProfileSummary,
  computeRelationshipProfileBoost,
  extractRcfaHighlights,
  type SnapshotSummaryLike,
} from "../services/relationshipProfile";
import { WARM_INTRO_ACTION_TYPE } from "../services/conciergeActionLog";
import {
  recordJourneyExperimentExposure,
  recordJourneyExperimentOutcome,
  resolveJourneyExperiment,
} from "../services/journeyExperimentService";
import { evaluateAgentRisk, recordMessagingInterstitial } from "../services/agentPersonas";

export const router = Router();

const chatConsentSchema = z
  .object({
    email: z.string().trim().min(1).email(),
    targetUserId: z.string().trim().min(1),
    confirm: z.boolean().optional().default(true),
  })
  .strict();

const chatMessagesQuerySchema = z
  .object({
    email: z.string().trim().min(1).email(),
    matchId: z.string().trim().min(1),
    limit: z.coerce.number().int().min(1).max(200).optional(),
    before: z.string().max(300).optional(),
  })
  .strict();

const chatMessageSendSchema = z
  .object({
    email: z.string().trim().min(1).email(),
    matchId: z.string().trim().min(1),
    body: z.string().trim().min(1).max(1000),
    clientRequestId: z.string().uuid().optional(),
    riskAcknowledged: z.boolean().optional(),
    riskDecisionId: z.string().uuid().optional(),
  })
  .strict();

const parsePositiveInt = (raw: string | undefined, fallback: number) => {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
};

const parseFiniteNumber = (raw: string | undefined, fallback: number) => {
  const parsed = Number.parseFloat(raw ?? "");
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return parsed;
};

const FREE_CORE_MATCH_LIMIT = parsePositiveInt(process.env.FREE_CORE_MATCH_LIMIT, 5);
const VERIFIED_LANE_SCORE_BOOST = parseFiniteNumber(process.env.VERIFIED_LANE_SCORE_BOOST, 8);
const MATCH_DROP_FREE_COOLDOWN_HOURS = parsePositiveInt(process.env.MATCH_DROP_FREE_COOLDOWN_HOURS, 72);
const MATCH_DROP_FOUNDING_COOLDOWN_HOURS = parsePositiveInt(process.env.MATCH_DROP_FOUNDING_COOLDOWN_HOURS, 24);
const MATCH_DROP_MEMBER_COOLDOWN_HOURS = parsePositiveInt(process.env.MATCH_DROP_MEMBER_COOLDOWN_HOURS, 12);
const MATCH_DROP_FREE_SLATE_SIZE = parsePositiveInt(process.env.MATCH_DROP_FREE_SLATE_SIZE, FREE_CORE_MATCH_LIMIT);
const MATCH_DROP_FOUNDING_SLATE_SIZE = parsePositiveInt(process.env.MATCH_DROP_FOUNDING_SLATE_SIZE, 12);
const MATCH_DROP_MEMBER_SLATE_SIZE = parsePositiveInt(process.env.MATCH_DROP_MEMBER_SLATE_SIZE, 16);
const RCFA_MATCH_MAX_BOOST = parseFiniteNumber(process.env.RCFA_MATCH_MAX_BOOST, 12);
const MATCH_RELATIONSHIP_PROFILE_MAX_BOOST = parseFiniteNumber(process.env.MATCH_RELATIONSHIP_PROFILE_MAX_BOOST, 8);
const MATCH_CHAT_OPEN_WINDOW_HOURS = parsePositiveInt(process.env.MATCH_CHAT_OPEN_WINDOW_HOURS, 72);

type MatchDropTier = "FREE_CORE" | "FOUNDING" | "MEMBER";

type MatchDropCadence = {
  tier: MatchDropTier;
  cooldownHours: number;
  slateSize: number;
};

type MatchDropMeta = {
  generatedAt: string;
  nextDropAt: string;
  tier: MatchDropTier;
  slateSize: number;
  cooldownHours: number;
  cached: boolean;
};

type MatchSlatePayload = {
  ok: true;
  items: unknown[];
  nextCursor?: string;
};

type RcfaCompatibility = ReturnType<typeof buildCompatibilityVector>;

function isMissingMatchSlateTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as { code?: unknown; message?: unknown; meta?: Record<string, unknown> };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const table = typeof candidate.meta?.table === "string" ? candidate.meta.table.toLowerCase() : "";
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  if (code === "P2021" && (table.includes("match_slates") || message.includes("match_slates"))) {
    return true;
  }
  return message.includes("match_slates") && (message.includes("does not exist") || message.includes("not found"));
}

function normalizeRequestedLimit(limit: number): number {
  return Math.max(1, Math.min(50, Math.round(limit)));
}

function mapMembershipTierToDropTier(tier: MembershipTier): MatchDropTier {
  if (tier === "FOUNDING_VERIFIED") {
    return "FOUNDING";
  }
  if (tier === "VERIFIED") {
    return "MEMBER";
  }
  return "FREE_CORE";
}

function getMatchCadenceForTier(tier: MembershipTier, requestedLimit: number): MatchDropCadence {
  const normalizedRequestedLimit = normalizeRequestedLimit(requestedLimit);
  const dropTier = mapMembershipTierToDropTier(tier);
  if (dropTier === "FOUNDING") {
    return {
      tier: dropTier,
      cooldownHours: MATCH_DROP_FOUNDING_COOLDOWN_HOURS,
      slateSize: Math.min(normalizedRequestedLimit, MATCH_DROP_FOUNDING_SLATE_SIZE),
    };
  }
  if (dropTier === "MEMBER") {
    return {
      tier: dropTier,
      cooldownHours: MATCH_DROP_MEMBER_COOLDOWN_HOURS,
      slateSize: Math.min(normalizedRequestedLimit, MATCH_DROP_MEMBER_SLATE_SIZE),
    };
  }

  // Preserve existing Free Core cap unless explicitly configured.
  const freeSlateCap = Math.min(MATCH_DROP_FREE_SLATE_SIZE, FREE_CORE_MATCH_LIMIT);
  return {
    tier: dropTier,
    cooldownHours: MATCH_DROP_FREE_COOLDOWN_HOURS,
    slateSize: Math.min(normalizedRequestedLimit, freeSlateCap),
  };
}

function parseForceRefresh(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

function parseMatchSlatePayload(value: unknown): MatchSlatePayload | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (record.ok !== true || !Array.isArray(record.items)) {
    return null;
  }
  const payload: MatchSlatePayload = {
    ok: true,
    items: record.items.map(sanitizeMemberMatchItem),
  };
  if (typeof record.nextCursor === "string" && record.nextCursor.trim().length > 0) {
    payload.nextCursor = record.nextCursor;
  }
  return payload;
}

function matchSlateIncludesUser(value: unknown, targetUserId: string): boolean {
  const payload = parseMatchSlatePayload(value);
  return Boolean(
    payload?.items.some(
      (item) =>
        Boolean(item) &&
        typeof item === "object" &&
        (item as Record<string, unknown>).id === targetUserId,
    ),
  );
}

function sanitizeMemberCompatibility(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  return {
    vector: Array.isArray(record.vector) ? record.vector : [],
    foundationalFit:
      record.foundationalFit && typeof record.foundationalFit === "object"
        ? record.foundationalFit
        : { mismatches: [], notes: [] },
  };
}

function sanitizeMemberMatchItem(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  return {
    id: record.id,
    reasons: Array.isArray(record.reasons) ? record.reasons : [],
    conflicts: Array.isArray(record.conflicts) ? record.conflicts : [],
    safeProfileSummary:
      record.safeProfileSummary && typeof record.safeProfileSummary === "object"
        ? record.safeProfileSummary
        : {},
    chemistryRerank:
      record.chemistryRerank && typeof record.chemistryRerank === "object"
        ? record.chemistryRerank
        : null,
    whyYoureSeeingThis: Array.isArray(record.whyYoureSeeingThis) ? record.whyYoureSeeingThis : [],
    explanations:
      record.explanations && typeof record.explanations === "object" ? record.explanations : {},
    compatibility: sanitizeMemberCompatibility(record.compatibility),
    chat: record.chat ?? null,
  };
}

function buildMatchDropMeta(
  cadence: MatchDropCadence,
  generatedAt: Date,
  nextDropAt: Date,
  cached: boolean,
): MatchDropMeta {
  return {
    generatedAt: generatedAt.toISOString(),
    nextDropAt: nextDropAt.toISOString(),
    tier: cadence.tier,
    slateSize: cadence.slateSize,
    cooldownHours: cadence.cooldownHours,
    cached,
  };
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.max(min, Math.min(max, value));
}

function dedupeText(items: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const values: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") {
      continue;
    }
    const trimmed = item.trim();
    if (!trimmed.length) {
      continue;
    }
    const normalized = trimmed.toLowerCase();
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    values.push(trimmed);
  }
  return values;
}

function computeRcfaBoost(compatibility: RcfaCompatibility | null, rcfaRankingActive: boolean): number {
  if (!rcfaRankingActive || !compatibility?.eligibleForRanking || compatibility.rankValue == null) {
    return 0;
  }
  const dimensions = Math.max(compatibility.vector.length, 1);
  const maxRankValue = dimensions * 3;
  const normalized = clamp(compatibility.rankValue / maxRankValue);
  return Number((normalized * RCFA_MATCH_MAX_BOOST).toFixed(3));
}

function buildRcfaExplanationBullets(compatibility: RcfaCompatibility | null): string[] {
  if (!compatibility?.eligibleForRanking || !compatibility.vector.length) {
    return [];
  }
  const strong = compatibility.vector
    .filter((item) => item.status === "STRONG" || item.status === "GOOD")
    .map((item) => item.label)
    .slice(0, 2);
  const watch = compatibility.vector
    .filter((item) => item.status === "WATCH")
    .map((item) => item.label)
    .slice(0, 1);
  const bullets: string[] = [];
  if (strong.length) {
    bullets.push(`RCFA fit is strongest on ${strong.join(" and ")}.`);
  }
  if (watch.length) {
    bullets.push(`RCFA suggests an early check-in on ${watch[0].toLowerCase()}.`);
  }
  if (compatibility.foundationalFit.mismatches.length) {
    bullets.push(`Explicit preference checks flagged: ${compatibility.foundationalFit.mismatches[0]}.`);
  }
  return bullets;
}

function buildWhyYoureSeeingThis(args: {
  reasons: string[];
  chemistryRerankApplied: boolean;
  compatibility: RcfaCompatibility | null;
}): string[] {
  const chemistryBullet = args.chemistryRerankApplied
    ? "Optional chemistry settings lightly fine-tuned this curated match."
    : null;
  const rcfaBullets = buildRcfaExplanationBullets(args.compatibility);
  const merged = dedupeText([
    chemistryBullet,
    ...rcfaBullets,
    ...args.reasons,
    "Aligned intake preferences across intent, values, and logistics.",
  ]);
  return merged.slice(0, 4);
}

function buildAugmentedReasons(args: {
  reasons: string[];
  chemistryRerankApplied: boolean;
  compatibility: RcfaCompatibility | null;
}): string[] {
  const chemistryReason = args.chemistryRerankApplied
    ? "Optional chemistry settings lightly shaped this curated order."
    : null;
  return dedupeText([chemistryReason, ...buildRcfaExplanationBullets(args.compatibility), ...args.reasons]).slice(0, 4);
}

function buildAugmentedConflicts(args: {
  conflicts: string[];
  compatibility: RcfaCompatibility | null;
}): string[] {
  const foundationalMismatch =
    args.compatibility?.foundationalFit.mismatches.length
      ? `Explicit preference mismatch: ${args.compatibility.foundationalFit.mismatches[0]}.`
      : null;
  return dedupeText([foundationalMismatch, ...args.conflicts, "No major conflicts identified from stored fields."]).slice(0, 4);
}

function buildCandidateSnapshotSummary(candidate: CandidateSnapshot): SnapshotSummaryLike {
  const relationshipIntent = candidate.readyFor?.[0] ?? null;
  return {
    relationshipIntent,
    ageRange: null,
    distanceKm: null,
    values: dedupeText(candidate.values),
    interests: dedupeText(candidate.interests),
    dealbreakers: dedupeText(candidate.dealbreakers ?? []),
    politicsConsent: Boolean(candidate.politics?.consent),
    politics:
      candidate.politics?.consent && candidate.politics.leaning && candidate.politics.importance && candidate.politics.openness
        ? {
            leaning: candidate.politics.leaning,
            importance: candidate.politics.importance,
            openness: candidate.politics.openness,
          }
        : null,
  };
}

function estimateCandidateReadinessPercent(candidate: CandidateSnapshot): number {
  let score = 0;
  if ((candidate.displayName ?? candidate.name).trim().length > 0) score += 20;
  if ((candidate.city ?? "").trim().length > 0) score += 15;
  if (typeof candidate.age === "number") score += 10;
  if ((candidate.about ?? candidate.tagline ?? "").trim().length > 0) score += 15;
  if ((candidate.readyFor ?? []).length > 0) score += 15;
  if (candidate.values.length > 0) score += 15;
  if (candidate.interests.length > 0) score += 10;
  return Math.min(100, score);
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

type MatchContextSource = {
  preferences?: {
    ageMin?: number | null;
    ageMax?: number | null;
    maxDistanceKm?: number | null;
    dealbreakers?: unknown;
  } | null;
  valuesMap?: { map?: unknown } | null;
};

function safeStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const filtered = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return filtered.length ? filtered : undefined;
}

function extractDealbreakerList(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    return safeStringArray(value);
  }
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const mustNot = safeStringArray(record.must_not ?? record.mustNot) ?? [];
  const safety = safeStringArray(record.safety) ?? [];
  const merged = Array.from(new Set([...mustNot, ...safety]));
  return merged.length ? merged : undefined;
}

function safeBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function safeHeightCm(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  if (value < 91 || value > 272) {
    return null;
  }
  return Math.round(value);
}

function parseCoordinates(value: unknown): MatchContext["location"] | null {
  if (!value) return null;
  if (Array.isArray(value) && value.length >= 2) {
    const latitude = Number(value[0]);
    const longitude = Number(value[1]);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { latitude, longitude };
    }
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const latitude = Number(record.latitude);
    const longitude = Number(record.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return { latitude, longitude };
    }
  }
  return null;
}

function safeLifestyle(value: unknown): MatchContext["lifestyle"] {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  return {
    smoking: typeof record.smoking === "string" ? (record.smoking as any) : null,
    drinking: typeof record.drinking === "string" ? (record.drinking as any) : null,
    wantsKids:
      typeof record.wantsKids === "string"
        ? (record.wantsKids as any)
        : typeof record.wants_kids === "string"
        ? (record.wants_kids as any)
        : null,
  };
}

function safePolitics(value: unknown, consent: unknown): MatchContext["politics"] {
  const consentValue = safeBoolean(consent);
  if (consentValue === false) {
    return { consent: false };
  }
  if (!value || typeof value !== "object") {
    return consentValue ? { consent: true } : null;
  }
  const record = value as Record<string, unknown>;
  const leaning =
    record.leaning === "conservative" ||
    record.leaning === "moderate" ||
    record.leaning === "liberal" ||
    record.leaning === "other" ||
    record.leaning === "prefer_not"
      ? record.leaning
      : null;
  const importance =
    record.importance === "not_important" ||
    record.importance === "somewhat" ||
    record.importance === "important" ||
    record.importance === "dealbreaker"
      ? record.importance
      : null;
  const openness =
    record.openness === "yes" ||
    record.openness === "maybe" ||
    record.openness === "no" ||
    record.openness === "prefer_not"
      ? record.openness
      : null;
  return {
    consent: consentValue ?? true,
    leaning,
    importance,
    openness,
  };
}

function getChemistryTagList(
  userTags: unknown,
  valuesMap: unknown,
): string[] {
  const direct = safeStringArray(userTags) ?? [];
  const map = valuesMap && typeof valuesMap === "object" ? (valuesMap as Record<string, unknown>) : {};
  const fromMap = safeStringArray(map.chemistry_tags) ?? [];
  const interests = safeStringArray(map.interests) ?? [];
  const all = [...direct, ...fromMap, ...interests].map((value) => value.trim().toLowerCase().replace(/\s+/g, "_"));
  return Array.from(new Set(all.filter((value) => value.length > 0)));
}

function buildMatchContext(source: MatchContextSource): MatchContext {
  const map = (source.valuesMap?.map ?? {}) as Record<string, unknown>;
  const ageMin = source.preferences?.ageMin;
  const ageMax = source.preferences?.ageMax;
  const ageRange =
    typeof ageMin === "number" || typeof ageMax === "number"
      ? { min: typeof ageMin === "number" ? ageMin : undefined, max: typeof ageMax === "number" ? ageMax : undefined }
      : undefined;
  const dealbreakers = extractDealbreakerList(map.dealbreakers) ?? extractDealbreakerList(source.preferences?.dealbreakers);

  return {
    ageRange,
    maxDistanceKm: typeof source.preferences?.maxDistanceKm === "number" ? source.preferences.maxDistanceKm : undefined,
    interests: safeStringArray(map.interests),
    values: safeStringArray(map.values),
    availability: safeStringArray(map.availability),
    lifestyle: safeLifestyle(map.lifestyle),
    dealbreakers,
    location: parseCoordinates(map.coordinates ?? map.location) ?? undefined,
    heightCm: safeHeightCm(map.height_cm),
    politics: safePolitics(map.politics, map.politics_consent),
  };
}

function scoreSnapshot(snapshot: any, cand: Candidate) {
  const values = snapshot?.valuesMap ?? {};

  const maxDistancePref = asNumber(values.distance_km) ?? 30;
  const candidateDistance = cand.distance_km;
  let distanceScore = 0;
  if (maxDistancePref > 0) {
    if (candidateDistance <= maxDistancePref) {
      const ratio = 1 - candidateDistance / Math.max(maxDistancePref, 1);
      distanceScore = Math.max(0, Math.round(40 * ratio));
    }
  } else {
    distanceScore = 20;
  }

  const ageRange = values.age_range ?? {};
  const minAgePref = asNumber(ageRange?.min);
  const maxAgePref = asNumber(ageRange?.max);
  let ageScore = 0;
  if (minAgePref == null && maxAgePref == null) {
    ageScore = 20;
  } else if (
    (minAgePref == null || cand.age >= minAgePref) &&
    (maxAgePref == null || cand.age <= maxAgePref)
  ) {
    ageScore = 35;
  } else {
    const target = cand.age < (minAgePref ?? cand.age) ? minAgePref ?? cand.age : maxAgePref ?? cand.age;
    const gap = Math.abs(cand.age - target);
    ageScore = Math.max(0, 35 - gap);
  }

  const lifestyle = values.lifestyle ?? {};
  const smokingScore = lifestyle.smoking && lifestyle.smoking === cand.lifestyle.smoking ? 15 : 0;
  const drinkingScore = lifestyle.drinking && lifestyle.drinking === cand.lifestyle.drinking ? 10 : 0;

  const total = distanceScore + ageScore + smokingScore + drinkingScore;
  return Math.max(0, Math.min(100, Math.round(total)));
}

function ensureSnapshot(input: any) {
  if (!input || typeof input !== "object") {
    return null;
  }
  return input;
}

async function findMatchBetween(userId: string, otherUserId: string) {
  return prisma.match.findFirst({
    where: {
      OR: [
        { a: userId, b: otherUserId },
        { a: otherUserId, b: userId },
      ],
    },
  });
}

async function ensureMatch(userId: string, otherUserId: string) {
  const existing = await findMatchBetween(userId, otherUserId);
  if (existing) {
    return existing;
  }
  const [a, b] = [userId, otherUserId].sort();
  const closesAt = computeIntroClosesAt();
  try {
    return await prisma.$transaction(async (tx) => {
      const match = await tx.match.create({
        data: {
          a,
          b,
          status: "chat_pending",
          closesAt,
        },
      });

      await emitMatchCreated(tx, {
        matchId: match.id,
        userIds: [match.a, match.b].filter(Boolean) as string[],
        status: match.status ?? "chat_pending",
      });

      return match;
    });
  } catch (error) {
    if ((error as { code?: string } | null)?.code !== "P2002") {
      throw error;
    }
    const concurrentlyCreated = await findMatchBetween(userId, otherUserId);
    if (!concurrentlyCreated) {
      throw error;
    }
    return concurrentlyCreated;
  }
}

function computeIntroClosesAt(now = new Date()): Date {
  return new Date(now.getTime() + MATCH_CHAT_OPEN_WINDOW_HOURS * 60 * 60 * 1000);
}

function isIntroWindowClosed(match: { closesAt: Date | null }, hasMessages: boolean, now = new Date()): boolean {
  return Boolean(match.closesAt && match.closesAt <= now && !hasMessages);
}

function buildChatState(match: {
  id: string;
  a: string | null;
  b: string | null;
  aChatConfirmedAt: Date | null;
  bChatConfirmedAt: Date | null;
  chatOpenedAt: Date | null;
  closesAt: Date | null;
},
viewerId: string,
options?: {
  hasMessages?: boolean;
  now?: Date;
},
) {
  const viewerIsA = match.a === viewerId;
  const youConfirmed = Boolean(viewerIsA ? match.aChatConfirmedAt : match.bChatConfirmedAt);
  const themConfirmed = Boolean(viewerIsA ? match.bChatConfirmedAt : match.aChatConfirmedAt);
  const hasMessages = Boolean(options?.hasMessages);
  const windowClosed = isIntroWindowClosed(match, hasMessages, options?.now);
  return {
    matchId: match.id,
    youConfirmed,
    themConfirmed,
    canChat: youConfirmed && themConfirmed && !windowClosed,
    chatOpenedAt: match.chatOpenedAt ? match.chatOpenedAt.toISOString() : null,
    closesAt: match.closesAt ? match.closesAt.toISOString() : null,
    windowClosed,
  };
}

router.get("/", requireFaceCheck("matching"), validate(matchQuerySchema, "query"), async (req, res) => {
  try {
    const { limit, force } = req.query as unknown as MatchQueryInput;

    const seeker = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: {
        profile: true,
        preferences: true,
        valuesMap: true,
      },
    });

    if (!seeker || !seeker.profile) {
      res.json({ ok: true, items: [] });
      return;
    }

    const excluded = new Set(await excludedMemberIds(seeker.id));
    const requestedLimit = limit ?? 20;
    const seekerChemistryInsights = (seeker as any).chemistryInsightsJson ?? null;
    const seekerTier = resolveMembershipTier({
      planStatus: seeker.planStatus,
      membershipActiveUntil: seeker.membershipActiveUntil,
      membershipSource: seeker.membershipSource,
      paypalPlanId: seeker.paypalSubscriptionId ?? null,
    });
    const seekerIsPaidLane = seekerTier !== "FREE";
    const cadence = getMatchCadenceForTier(seekerTier, requestedLimit);
    const forceRefresh = parseForceRefresh(force);

    let existingSlate:
      | {
          id: string;
          userId: string;
          generatedAt: Date;
          nextDropAt: Date;
          tier: string;
          slateSize: number;
          data: unknown;
        }
      | null = null;
    try {
      existingSlate = await prisma.matchSlate.findUnique({
        where: { userId: seeker.id },
      });
    } catch (error) {
      if (!isMissingMatchSlateTableError(error)) {
        throw error;
      }
      console.warn("[matches] match_slates table unavailable; serving uncached response", {
        userId: seeker.id,
      });
    }
    const hasSameTierSlate = existingSlate?.tier === cadence.tier;
    const cachedPayload = parseMatchSlatePayload(existingSlate?.data ?? null);
    const now = new Date();
    const dropLocked =
      Boolean(existingSlate) &&
      hasSameTierSlate &&
      Boolean(existingSlate?.nextDropAt && existingSlate.nextDropAt > now);

    if (cachedPayload && existingSlate && dropLocked) {
      if (forceRefresh) {
        console.info("[matches] force refresh requested before next drop; returning cached slate", {
          userId: seeker.id,
          nextDropAt: existingSlate.nextDropAt.toISOString(),
        });
      }
      res.json({
        ...cachedPayload,
        items: cachedPayload.items.filter((item: any) => !excluded.has(item.id)),
        meta: buildMatchDropMeta(cadence, existingSlate.generatedAt, existingSlate.nextDropAt, true),
      });
      return;
    }

    const snapshots = await loadCandidateSnapshots(requestedLimit);
    const matchContext = buildMatchContext(seeker);
    const requestId = (req as any).requestId ?? null;
    const experimentKey = getMatchRankingExperimentKey();
    const experiment = await resolveExperimentContext({ userId: seeker.id, key: experimentKey, requestId });
    const chemistryExperiment = await resolveJourneyExperiment({
      key: CHEMISTRY_RERANK_EXPERIMENT_KEY,
      userId: seeker.id,
      requestId,
    });
    const rcfaRankingActive =
      rcfaEnabled() && (rcfaMatchRankingEnabled() || experimentVariantEnablesRcfaRanking(experiment.variant));
    const ranker = getRankerForVariant(experiment.variant);
    const rankerContext: RankerContext = { ...matchContext, userId: seeker.id };
    const ranked = await ranker.rank(snapshots, rankerContext, requestedLimit);
    const rankedItems = ranked.items.filter((entry) => entry.candidate.id !== seeker.id && !excluded.has(entry.candidate.id));
    const rankedCandidateIds = rankedItems.map((entry) => entry.candidate.id);
    const queryableCandidateIds = rankedCandidateIds.filter((candidateId) => isUuidLike(candidateId));

    const candidateStatuses = queryableCandidateIds.length
      ? await prisma.user.findMany({
          where: { id: { in: queryableCandidateIds } },
          select: {
            id: true,
            phoneVerified: true,
            selfieStatus: true,
            faceCheckStatus: true,
            planStatus: true,
            membershipActiveUntil: true,
            membershipSource: true,
            chemistryStatus: true,
            chemistryUpdatedAt: true,
            chemistryConsentJson: true,
            chemistryTags: true,
            chemistryInsightsJson: true,
            rcfaStatus: true,
          },
        })
      : [];

    const candidateStatusMap = new Map<string, (typeof candidateStatuses)[number]>();
    candidateStatuses.forEach((candidate) => {
      candidateStatusMap.set(candidate.id, candidate);
    });
    const candidateBehaviorMap = await getUserMatchBehaviorMetrics(queryableCandidateIds);

    const preRankedItems = rankedItems
      .map((entry) => {
        const candidateStatus = candidateStatusMap.get(entry.candidate.id);
        const candidateIsPaidLane = candidateStatus
          ? isMembershipActive({
              planStatus: candidateStatus.planStatus ?? "inactive",
              membershipActiveUntil: candidateStatus.membershipActiveUntil ?? null,
            })
          : false;
        const laneBoost = candidateIsPaidLane
          ? seekerIsPaidLane
            ? VERIFIED_LANE_SCORE_BOOST
            : Math.max(1, VERIFIED_LANE_SCORE_BOOST / 2)
          : 0;
        return {
          ...entry,
          baseAdjustedScore: entry.score + laneBoost,
          candidateIsPaidLane,
          candidateChemistryTruth: {
            chemistryStatus: candidateStatus?.chemistryStatus ?? "off",
            chemistryUpdatedAt: candidateStatus?.chemistryUpdatedAt ?? null,
            chemistryConsentJson: candidateStatus?.chemistryConsentJson ?? null,
            chemistryInsightsJson: candidateStatus?.chemistryInsightsJson ?? null,
          },
        };
      });

    const candidateIdsForRcfa = preRankedItems
      .map((entry) => entry.candidate.id)
      .filter((candidateId) => isUuidLike(candidateId));

    const candidatePhotoVerified = new Map<string, boolean>();
    const candidatePaidLane = new Map<string, boolean>();
    for (const candidate of candidateStatuses) {
      candidatePhotoVerified.set(candidate.id, candidate.selfieStatus === "approved");
      candidatePaidLane.set(
        candidate.id,
        isMembershipActive({
          planStatus: candidate.planStatus ?? "inactive",
          membershipActiveUntil: candidate.membershipActiveUntil ?? null,
        }),
      );
    }

    let rcfaCompatibilityMap: Map<string, ReturnType<typeof buildCompatibilityVector>> | null = null;
    const latestRcfaByUser = new Map<
      string,
      {
        interpretability: "INTERPRETABLE" | "CAUTION" | "NOT_INTERPRETABLE";
        dataQualityScore: number;
        profileSummary: unknown;
      }
    >();
    if (rcfaEnabled() && (rcfaRankingActive || rcfaExplanationsEnabled()) && candidateIdsForRcfa.length) {
      try {
        const rcfaResults = await prisma.rcfaAssessmentResult.findMany({
          where: {
            userId: { in: [seeker.id, ...candidateIdsForRcfa] },
          },
          orderBy: { completedAt: "desc" },
        });

        const latestByUser = new Map<string, typeof rcfaResults[number]>();
        rcfaResults.forEach((result) => {
          const existing = latestByUser.get(result.userId);
          if (!existing || existing.completedAt < result.completedAt) {
            latestByUser.set(result.userId, result);
          }
        });
        latestByUser.forEach((result, key) => {
          latestRcfaByUser.set(key, {
            interpretability: result.interpretability,
            dataQualityScore: result.dataQualityScore,
            profileSummary: result.profileSummary,
          });
        });

        const cacheVersionFor = (resultA: typeof rcfaResults[number], resultB: typeof rcfaResults[number]) => {
          const orderedResultIds = [resultA, resultB]
            .sort((left, right) => left.userId.localeCompare(right.userId))
            .map((result) => result.id);
          return `rcfa_v1:${orderedResultIds.join(":")}`;
        };
        const cacheSelectors = candidateIdsForRcfa.flatMap((candidateId) => {
          const resultA = latestByUser.get(seeker.id);
          const resultB = latestByUser.get(candidateId);
          if (!resultA || !resultB) return [];
          const [userAId, userBId] = [seeker.id, candidateId].sort();
          return [{ userAId, userBId, version: cacheVersionFor(resultA, resultB) }];
        });
        const cacheRecords = cacheSelectors.length
          ? await prisma.rcfaCompatibilityCache.findMany({ where: { OR: cacheSelectors } })
          : [];
        const cacheMap = new Map<string, typeof cacheRecords[number]>();
        cacheRecords.forEach((record) => {
          cacheMap.set(`${record.userAId}:${record.userBId}`, record);
        });

        rcfaCompatibilityMap = new Map();
        for (const candidateId of candidateIdsForRcfa) {
          const resultA = latestByUser.get(seeker.id);
          const resultB = latestByUser.get(candidateId);
          if (!resultA || !resultB) continue;
          const [userAId, userBId] = [seeker.id, candidateId].sort();
          const cacheVersion = cacheVersionFor(resultA, resultB);
          const cacheKey = `${userAId}:${userBId}`;
          const cached = cacheMap.get(cacheKey);
          const currentResultsAreInterpretable =
            resultA.interpretability !== "NOT_INTERPRETABLE" &&
            resultB.interpretability !== "NOT_INTERPRETABLE";
          if (cached && currentResultsAreInterpretable) {
            rcfaCompatibilityMap.set(candidateId, {
              vector: cached.vector as any,
              foundationalFit: cached.foundational as any,
              rankValue: cached.rankValue ?? null,
              eligibleForRanking: cached.rankValue != null,
            });
            continue;
          }
          const compatibility = buildCompatibilityVector(
            {
              userId: seeker.id,
              constructScores: resultA.constructScores as any,
              preferenceProfile: (resultA.preferenceProfile ?? {}) as any,
              validity: resultA.validityReport as any,
            },
            {
              userId: candidateId,
              constructScores: resultB.constructScores as any,
              preferenceProfile: (resultB.preferenceProfile ?? {}) as any,
              validity: resultB.validityReport as any,
            },
          );
          rcfaCompatibilityMap.set(candidateId, compatibility);
          if (!compatibility.eligibleForRanking) {
            continue;
          }
          await prisma.rcfaCompatibilityCache.create({
            data: {
              userAId,
              userBId,
              version: cacheVersion,
              vector: compatibility.vector as any,
              foundational: compatibility.foundationalFit as any,
              rankValue: compatibility.rankValue ?? null,
            },
          });
        }
      } catch (error) {
        console.warn("[matches] rcfa compatibility unavailable; continuing without rcfa vector", {
          error: error instanceof Error ? error.message : String(error),
          seekerId: seeker.id,
          candidateCount: candidateIdsForRcfa.length,
        });
      }
    }

    const baselineRankedItems = preRankedItems
      .map((entry) => {
        const candidateStatus = candidateStatusMap.get(entry.candidate.id);
        const candidateTier = candidateStatus
          ? resolveMembershipTier({
              planStatus: candidateStatus.planStatus ?? "inactive",
              membershipActiveUntil: candidateStatus.membershipActiveUntil ?? null,
              membershipSource: candidateStatus.membershipSource ?? null,
              paypalPlanId: null,
            })
          : "FREE";
        const candidateRcfa = latestRcfaByUser.get(entry.candidate.id);
        const candidateRelationshipProfile = buildRelationshipProfileSummary({
          profileReadinessPercent: estimateCandidateReadinessPercent(entry.candidate),
          intakeStatus: "submitted",
          membershipTier: mapMembershipTierToDropTier(candidateTier),
          snapshotSummary: buildCandidateSnapshotSummary(entry.candidate),
          verification: {
            phoneVerified: candidateStatus?.phoneVerified ?? false,
            selfieStatus: candidateStatus?.selfieStatus ?? "none",
            faceCheckStatus: candidateStatus?.faceCheckStatus ?? null,
          },
          chemistry: {
            status: candidateStatus?.chemistryStatus ?? "off",
            hasInsights: Boolean(candidateStatus?.chemistryInsightsJson),
            tagCount: getChemistryTagList(candidateStatus?.chemistryTags, { interests: entry.candidate.interests }).length,
          },
          rcfa: {
            status: candidateStatus?.rcfaStatus ?? "NOT_STARTED",
            interpretability: candidateRcfa?.interpretability ?? null,
            dataQualityScore: candidateRcfa?.dataQualityScore ?? null,
            highlights: extractRcfaHighlights(candidateRcfa?.profileSummary ?? null),
          },
          behavior: candidateBehaviorMap.get(entry.candidate.id) ?? {
            activeDays30: 0,
            chatsOpened30: 0,
            messagesSent30: 0,
            successfulDates90: 0,
            noShowOrFailedDates90: 0,
            reportsAgainst90: 0,
          },
        });
        const compatibility = rcfaCompatibilityMap?.get(entry.candidate.id) ?? null;
        const rcfaBoost = computeRcfaBoost(compatibility, rcfaRankingActive);
        const relationshipProfileBoost = computeRelationshipProfileBoost(
          candidateRelationshipProfile.overallScore,
          MATCH_RELATIONSHIP_PROFILE_MAX_BOOST,
        );
        return {
          ...entry,
          rcfaBoost,
          relationshipProfileBoost,
          baselineAdjustedScore: entry.baseAdjustedScore + rcfaBoost + relationshipProfileBoost,
        };
      })
      .sort((left, right) => right.baselineAdjustedScore - left.baselineAdjustedScore);

    const topBaselineScore = baselineRankedItems[0]?.baselineAdjustedScore ?? 0;
    const boostedRankedItems = baselineRankedItems
      .map((entry, index) => {
        const chemistryDecision = buildChemistryRerankDecision({
          featureEnabled: chemistryV2MatchRankingEnabled(),
          experimentVariant: chemistryExperiment.variant,
          viewer: {
            chemistryStatus: seeker.chemistryStatus ?? "off",
            chemistryUpdatedAt: seeker.chemistryUpdatedAt ?? null,
            chemistryConsentJson: seeker.chemistryConsentJson ?? null,
            chemistryInsightsJson: seekerChemistryInsights,
          },
          candidate: entry.candidateChemistryTruth,
          baselineRank: index,
          baselineScore: entry.baselineAdjustedScore,
          topScore: topBaselineScore,
        });
        return {
          ...entry,
          chemistryRerank: chemistryDecision,
          adjustedScore: entry.baselineAdjustedScore + chemistryDecision.boost,
        };
      })
      .sort((left, right) => right.adjustedScore - left.adjustedScore);

    const selectedRankedItems = boostedRankedItems.slice(0, cadence.slateSize);
    const candidateIds = selectedRankedItems.map((entry) => entry.candidate.id);
    const queryableSelectedCandidateIds = candidateIds.filter((candidateId) => isUuidLike(candidateId));
    const generatedAt = new Date();
    await recordExperimentExposure({
      experimentId: experiment.experimentId,
      userId: seeker.id,
      variant: experiment.variant,
      surface: "match_slate",
      requestId,
    });
    await recordJourneyExperimentExposure({
      key: CHEMISTRY_RERANK_EXPERIMENT_KEY,
      userId: seeker.id,
      surface: "matches_curated_slate",
      dedupeKey: `slate:${generatedAt.toISOString()}`,
      requestId,
    });
    await Promise.all(
      selectedRankedItems
        .filter((entry) => entry.chemistryRerank.applied)
        .map((entry) =>
          recordJourneyExperimentOutcome({
            key: CHEMISTRY_RERANK_EXPERIMENT_KEY,
            userId: seeker.id,
            type: "chemistry_rerank.applied",
            dedupeKey: `match:${entry.candidate.id}:slate:${generatedAt.toISOString()}`,
            meta: {
              candidateId: entry.candidate.id,
              boostBand: entry.chemistryRerank.boostBand,
              confidenceBucket: entry.chemistryRerank.confidenceBucket,
            },
            requestId,
          }),
        ),
    );

    const matches = queryableSelectedCandidateIds.length
      ? await prisma.match.findMany({
          where: {
            OR: [
              { a: seeker.id, b: { in: queryableSelectedCandidateIds } },
              { b: seeker.id, a: { in: queryableSelectedCandidateIds } },
            ],
          },
          include: {
            messages: {
              orderBy: { createdAt: "desc" },
              take: 1,
              select: {
                body: true,
                createdAt: true,
                senderId: true,
              },
            },
          },
        })
      : [];

    const matchMap = new Map<string, typeof matches[number]>();
    for (const match of matches) {
      if (!match.a || !match.b) continue;
      if (match.a === seeker.id && match.b) {
        matchMap.set(match.b, match);
      } else if (match.b === seeker.id && match.a) {
        matchMap.set(match.a, match);
      }
    }

    const items = selectedRankedItems.map((entry) => {
      const snapshot = entry.candidate;
      const match = matchMap.get(snapshot.id);
      let chat: Record<string, unknown> | null = null;
      if (match) {
        const chatState = buildChatState(match, seeker.id, {
          hasMessages: Boolean(match.messages?.[0]),
        });
        const lastMessage = match.messages?.[0];
        chat = {
          ...chatState,
          lastMessage: lastMessage
            ? {
                body: lastMessage.body,
                senderId: lastMessage.senderId,
                createdAt: lastMessage.createdAt.toISOString(),
              }
            : null,
        };
      }

      const rcfaCompatibility = rcfaCompatibilityMap?.get(snapshot.id) ?? null;
      const chemistryRerank = buildChemistryRerankMemberSummary(entry.chemistryRerank);
      const reasons = buildAugmentedReasons({
        reasons: entry.reasons,
        chemistryRerankApplied: chemistryRerank.applied,
        compatibility: rcfaCompatibility,
      });
      const conflicts = buildAugmentedConflicts({
        conflicts: entry.conflicts,
        compatibility: rcfaCompatibility,
      });
      const whyYoureSeeingThis = buildWhyYoureSeeingThis({
        reasons,
        chemistryRerankApplied: chemistryRerank.applied,
        compatibility: rcfaCompatibility,
      });
      return {
        id: snapshot.id,
        reasons,
        conflicts,
        safeProfileSummary: {
          displayName: snapshot.name,
          city: snapshot.city ?? undefined,
          photoVerified: candidatePhotoVerified.get(snapshot.id) ?? false,
          verifiedLane: candidatePaidLane.get(snapshot.id) ?? false,
        },
        chemistryRerank,
        whyYoureSeeingThis,
        explanations: {},
        compatibility: sanitizeMemberCompatibility(rcfaCompatibility),
        chat,
      };
    });

    const responsePayload: MatchSlatePayload = { ok: true, items };
    const nextDropAt = new Date(generatedAt.getTime() + cadence.cooldownHours * 60 * 60 * 1000);

    try {
      await prisma.matchSlate.upsert({
        where: { userId: seeker.id },
        create: {
          userId: seeker.id,
          generatedAt,
          nextDropAt,
          tier: cadence.tier,
          slateSize: cadence.slateSize,
          data: responsePayload as any,
        },
        update: {
          generatedAt,
          nextDropAt,
          tier: cadence.tier,
          slateSize: cadence.slateSize,
          data: responsePayload as any,
        },
      });
    } catch (error) {
      if (!isMissingMatchSlateTableError(error)) {
        throw error;
      }
      console.warn("[matches] unable to persist match drop slate; returning generated response only", {
        userId: seeker.id,
      });
    }

    res.json({
      ...responsePayload,
      meta: buildMatchDropMeta(cadence, generatedAt, nextDropAt, false),
    });
  } catch (error: any) {
    console.error("matches lookup error:", error?.message || error);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.get("/drops", requireFaceCheck("matching"), validate(matchQuerySchema, "query"), async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
      },
    });
    if (!user) {
      res.json({ ok: true, items: [], count: 0, source: "none" });
      return;
    }

    const slate = await prisma.matchSlate.findUnique({
      where: { userId: user.id },
      select: {
        data: true,
        generatedAt: true,
        nextDropAt: true,
        tier: true,
      },
    });
    const payload = parseMatchSlatePayload(slate?.data ?? null);
    if (!payload) {
      res.json({ ok: true, items: [], count: 0, source: "none" });
      return;
    }

    const excluded = new Set(await excludedMemberIds(user.id));
    const dropCount = chemistryDropCount();
    const items = payload.items.filter((item: any) => !excluded.has(item.id)).slice(0, dropCount).map((entry: any) => {
      const chemistryRerankApplied = Boolean(entry?.chemistryRerank?.applied);
      const existingWhy = Array.isArray(entry?.whyYoureSeeingThis)
        ? entry.whyYoureSeeingThis.filter((item: unknown) => typeof item === "string")
        : [];
      const whyYoureSeeingThis = existingWhy.length
        ? existingWhy
        : chemistryRerankApplied
        ? ["Optional chemistry settings lightly fine-tuned this curated match."]
        : ["This match aligns with your intent and profile preferences."];
      return sanitizeMemberMatchItem({
        ...entry,
        whyYoureSeeingThis,
      });
    });
    res.json({
      ok: true,
      items,
      count: items.length,
      source: "match_slate",
      meta: slate
        ? {
            generatedAt: slate.generatedAt.toISOString(),
            nextDropAt: slate.nextDropAt.toISOString(),
            tier: slate.tier,
          }
        : null,
    });
  } catch (error: any) {
    console.error("drops lookup error:", error?.message || error);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.post("/suggestions", requireFaceCheck("matching"), async (req, res) => {
  try {
    const { snapshot: rawSnapshot, yourName } = req.body || {};
    const snapshot = ensureSnapshot(rawSnapshot);
    if (!snapshot) {
      res.status(400).json({ ok: false, error: "missing snapshot" });
      return;
    }

    const ranked = CANDIDATES.map((candidate) => ({
      candidate,
      score: scoreSnapshot(snapshot, candidate),
    }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.min(5, CANDIDATES.length));

    const results: Array<Record<string, unknown>> = [];

    for (const { candidate } of ranked) {
      let brief = "";
      try {
        brief = await whyThisCouldWork(snapshot, candidate);
      } catch (briefError) {
        console.warn("whyThisCouldWork failed:", (briefError as any)?.message || briefError);
      }
      if (!brief || !brief.trim().length) {
        brief = `You and ${candidate.name} share compatible pacing and priorities. Suggest a relaxed coffee nearby to confirm the vibe.`;
      }

      results.push({
        ...candidate,
        brief,
        yourName: yourName || null,
      });
    }

    const limited = results.length >= 3 ? results : CANDIDATES.slice(0, 3).map((candidate) => ({
      ...candidate,
      brief:
        `You and ${candidate.name} share compatible pacing and priorities. Suggest a relaxed coffee nearby to confirm the vibe.`,
      yourName: yourName || null,
    }));

    res.json({ ok: true, suggestions: limited });
  } catch (error: any) {
    console.error("suggestions error:", error?.message || error);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.post("/openers", async (req, res) => {
  try {
    const { yourName, theirName, brief } = req.body || {};
    const openers = await firstMessageOpeners(yourName || "You", theirName || "Them", brief || "");
    res.json({ ok: true, openers });
  } catch (error: any) {
    console.error("openers error:", error?.message || error);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.post("/intro/draft", async (req, res) => {
  try {
    const { yourName, theirName, brief } = req.body || {};
    const requestedCity =
      typeof req.body?.city === "string"
        ? req.body.city
        : typeof req.body?.profile?.city === "string"
          ? req.body.profile.city
          : "";
    const city = requestedCity.trim() || DEFAULTS.pilotCity || "Texas";
    const draft = await draftIntroPlan(city, yourName || "You", theirName || "Them", brief || "");
    res.json({ ok: true, draft });
  } catch (error: any) {
    console.error("intro draft error:", error?.message || error);
    res.status(500).json({ ok: false, error: "server error" });
  }
});

router.post(
  "/chat/consent",
  requireHighTrust(),
  requireBasicIdentity(),
  requireFaceCheck("messaging"),
  validate(chatConsentSchema),
  async (req, res) => {
  const payload = req.body as z.infer<typeof chatConsentSchema>;
  try {
    const viewer = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!viewer) {
      res.status(404).json({ ok: false, error: "viewer_not_found" });
      return;
    }

    if (viewer.id === payload.targetUserId) {
      res.status(400).json({ ok: false, error: "cannot_chat_with_self" });
      return;
    }

    let match = await findMatchBetween(viewer.id, payload.targetUserId);
    if (!match) {
      const slate = await prisma.matchSlate.findUnique({
        where: { userId: viewer.id },
        select: { data: true },
      });
      if (!matchSlateIncludesUser(slate?.data ?? null, payload.targetUserId)) {
        res.status(404).json({ ok: false, error: "match_not_found" });
        return;
      }
    }

    const target = await prisma.user.findUnique({ where: { id: payload.targetUserId } });
    if (!target) {
      res.status(404).json({ ok: false, error: "target_not_found" });
      return;
    }

    match ??= await ensureMatch(viewer.id, target.id);
    const hasMessages = (await prisma.matchMessage.count({
      where: { matchId: match.id },
    })) > 0;
    if (isIntroWindowClosed(match, hasMessages)) {
      if (match.status !== "chat_closed") {
        await prisma.match.update({
          where: { id: match.id },
          data: { status: "chat_closed" },
        });
      }
      res.status(410).json({
        ok: false,
        error: "chat_window_closed",
        code: "CHAT_WINDOW_CLOSED",
        userMessage: "This intro window expired before the first message. Wait for the next match drop.",
        closesAt: match.closesAt ? match.closesAt.toISOString() : null,
      });
      return;
    }
    const viewerIsA = match.a === viewer.id;
    const now = new Date();
    const confirm = payload.confirm ?? true;
    const openedNow = confirm && !match.chatOpenedAt && Boolean(viewerIsA ? match.bChatConfirmedAt : match.aChatConfirmedAt);

    const updateData: Record<string, unknown> = {
      status: "chat_pending",
    };
    if (!match.closesAt && !hasMessages) {
      updateData.closesAt = computeIntroClosesAt(now);
    }

    if (viewerIsA) {
      updateData.aChatConfirmedAt = confirm ? now : null;
    } else {
      updateData.bChatConfirmedAt = confirm ? now : null;
    }

    const otherConfirmed = Boolean(
      viewerIsA ? match.bChatConfirmedAt : match.aChatConfirmedAt,
    );

    if (confirm && otherConfirmed) {
      updateData.chatOpenedAt = match.chatOpenedAt ?? now;
      updateData.status = "chat_open";
    } else if (!confirm) {
      updateData.chatOpenedAt = null;
    }

    const consentMatchId = match.id;
    match = await prisma.$transaction(async tx => {
      await lockMemberPair(tx, viewer.id, target.id);
      if (await memberPairIsBlocked(viewer.id, target.id, tx)) throw new Error("connection_unavailable");
      return tx.match.update({ where: { id: consentMatchId }, data: updateData });
    });

    if (openedNow) {
      const requestId = (req as any).requestId ?? null;
      await emitMatchChatOpened(prisma, {
        matchId: match.id,
        userIds: [viewer.id, target.id],
        openedAt: now.toISOString(),
      });
      await recordMatchRankingOutcomeForUsers({
        userIds: [viewer.id, target.id],
        type: "chat_open",
        meta: { matchId: match.id },
        requestId,
      });
    }

    const chat = buildChatState(match, viewer.id, { hasMessages, now });
    res.json({ ok: true, chat });
  } catch (error) {
    console.error("chat consent error", error);
    res.status(500).json({ ok: false, error: "chat_consent_failed" });
  }
  },
);

router.get("/chat/messages", requireFaceCheck("messaging"), validate(chatMessagesQuerySchema, "query"), async (req, res) => {
  const payload = req.query as unknown as z.infer<typeof chatMessagesQuerySchema>;
  try {
    const viewer = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        solicitationStrikes: true,
        lastSolicitationAt: true,
        profile: { select: { bio: true } }
      },
    });
    if (!viewer) {
      res.status(404).json({ ok: false, error: "viewer_not_found" });
      return;
    }

    const pageSize = payload.limit ?? 100;
    const cursor = decodeHistoryCursor(payload.before);
    const match = await prisma.match.findUnique({
      where: { id: payload.matchId },
      include: {
        messages: {
          where: beforeCursor(cursor),
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: pageSize + 1,
        },
      },
    });

    if (!match) {
      res.status(404).json({ ok: false, error: "match_not_found" });
      return;
    }

    if (match.a !== viewer.id && match.b !== viewer.id) {
      res.status(403).json({ ok: false, error: "not_part_of_match" });
      return;
    }
    const otherMemberId = match.a === viewer.id ? match.b : match.a;
    if (otherMemberId && (await memberPairIsBlocked(viewer.id, otherMemberId))) {
      res.status(404).json({ ok: false, code: "CONNECTION_UNAVAILABLE", userMessage: "This connection is no longer available." });
      return;
    }

    const hasOlder = match.messages.length > pageSize;
    const page = match.messages.slice(0, pageSize);
    const windowClosed = isIntroWindowClosed(match, match.messages.length > 0);
    const chat = buildChatState(match, viewer.id, { hasMessages: match.messages.length > 0 });
    const messages = [...page].reverse().map((message) => ({
      id: message.id,
      senderId: message.senderId,
      body: message.body,
      createdAt: message.createdAt.toISOString(),
      isYou: message.senderId === viewer.id,
    }));

    res.json({
      ok: true,
      chat: {
        ...chat,
        canChat: chat.canChat && !windowClosed,
        windowClosed,
      },
      messages,
      nextCursor: hasOlder && page.length ? encodeHistoryCursor(page[page.length - 1]) : null,
    });
  } catch (error) {
    if (error instanceof AppError) { res.status(error.statusCode).json({ userMessage: error.message }); return; }
    console.error("chat messages fetch error", error);
    res.status(500).json({ ok: false, error: "chat_messages_failed" });
  }
});

router.post(
  "/chat/messages",
  requireHighTrust(),
  requireBasicIdentity(),
  requireFaceCheck("messaging"),
  validate(chatMessageSendSchema),
  async (req, res) => {
  const payload = req.body as z.infer<typeof chatMessageSendSchema>;
  try {
    const viewer = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        id: true,
        solicitationStrikes: true,
        lastSolicitationAt: true,
        profile: { select: { bio: true } }
      },
    });
    if (!viewer) {
      res.status(404).json({ ok: false, error: "viewer_not_found" });
      return;
    }

    const match = await prisma.match.findUnique({ where: { id: payload.matchId } });
    if (!match) {
      res.status(404).json({ ok: false, error: "match_not_found" });
      return;
    }

    if (match.a !== viewer.id && match.b !== viewer.id) {
      res.status(403).json({ ok: false, error: "not_part_of_match" });
      return;
    }

    const viewerIsA = match.a === viewer.id;
    const youConfirmed = Boolean(
      viewerIsA ? match.aChatConfirmedAt : match.bChatConfirmedAt,
    );
    const themConfirmed = Boolean(
      viewerIsA ? match.bChatConfirmedAt : match.aChatConfirmedAt,
    );

    if (!(youConfirmed && themConfirmed)) {
      res.status(403).json({ ok: false, error: "chat_not_ready" });
      return;
    }

    const priorCount = await prisma.matchMessage.count({ where: { matchId: match.id } });
    if (isIntroWindowClosed(match, priorCount > 0)) {
      if (match.status !== "chat_closed") {
        await prisma.match.update({
          where: { id: match.id },
          data: { status: "chat_closed" },
        });
      }
      res.status(410).json({
        ok: false,
        error: "chat_window_closed",
        code: "CHAT_WINDOW_CLOSED",
        userMessage: "This intro window expired before the first message. Wait for the next match drop.",
        closesAt: match.closesAt ? match.closesAt.toISOString() : null,
      });
      return;
    }

    const trimmedBody = payload.body.trim();
    if (!trimmedBody) {
      res.status(400).json({ ok: false, error: "empty_message" });
      return;
    }

    const guardrailsEnabled = abuseGuardrailsEnabled();
    if (guardrailsEnabled) {
      const cooldown = getSolicitationCooldown({
        solicitationStrikes: viewer.solicitationStrikes ?? 0,
        lastSolicitationAt: viewer.lastSolicitationAt ?? null
      });
      if (cooldown.blocked) {
        res.status(429).json({
          ok: false,
          error: "messaging_cooldown_solicitation",
          code: "MESSAGING_COOLDOWN_SOLICITATION",
          retryAfterSeconds: cooldown.retryAfterSeconds
        });
        return;
      }

      if (priorCount < 5) {
        const priorMessages = await prisma.matchMessage.findMany({
          where: { matchId: match.id },
          orderBy: { createdAt: "asc" },
          take: 4,
          select: { body: true, createdAt: true }
        });
        const now = new Date();
        const messagesForScoring = [
          ...priorMessages.map((message) => ({ text: message.body, createdAt: message.createdAt })),
          { text: trimmedBody, createdAt: now }
        ].slice(0, 5);

        const bio = viewer.profile?.bio ?? null;
        const currentMessageDomains = extractDomains(trimmedBody);
        const priorMessageDomains = new Set<string>();
        for (const message of priorMessages) {
          for (const domain of extractDomains(message.body)) {
            priorMessageDomains.add(domain);
          }
        }
        const allMessageDomains = Array.from(
          new Set([...priorMessageDomains, ...currentMessageDomains])
        );
        const bioDomains = bio ? extractDomains(bio) : [];
        const outboundDomains = Array.from(new Set([...allMessageDomains, ...bioDomains]));

        const score = scoreSolicitation({
          bio,
          outboundDomains,
          messages: messagesForScoring
        });

        if (shouldWarn(score.score) || shouldThrottle(score.score)) {
          const signal = await recordModerationSignal({
            userId: viewer.id,
            kind: "job_solicitation",
            score: score.score,
            reasons: score.reasons,
            context: buildSolicitationContext({
              source: "message",
              score,
              domains: outboundDomains,
              messageCount: messagesForScoring.length,
              containsLinks: currentMessageDomains.length > 0
            })
          });

          console.info(
            JSON.stringify({
              event: "solicitation_guardrail.triggered",
              requestId: (req as any).requestId,
              userId: viewer.id,
              matchId: match.id,
              score: score.score,
              reasons: score.reasons
            })
          );

          if (shouldThrottle(score.score)) {
            await applyVisibilityThrottle(viewer.id);
            const strikeResult = await applySolicitationStrike({
              userId: viewer.id,
              state: {
                solicitationStrikes: viewer.solicitationStrikes ?? 0,
                lastSolicitationAt: viewer.lastSolicitationAt ?? null
              },
              now
            });
            if (strikeResult.cooldown.blocked) {
              res.status(429).json({
                ok: false,
                error: "messaging_cooldown_solicitation",
                code: "MESSAGING_COOLDOWN_SOLICITATION",
                retryAfterSeconds: strikeResult.cooldown.retryAfterSeconds,
                signalId: signal.id
              });
              return;
            }
          }

          const blockLinks = shouldThrottle(score.score) && currentMessageDomains.length > 0;
          res.status(422).json({
            ok: false,
            error: blockLinks ? "message_blocked_outbound_links" : "message_needs_edit_solicitation",
            code: blockLinks ? "MESSAGE_BLOCKED_OUTBOUND_LINKS" : "MESSAGE_NEEDS_EDIT_SOLICITATION",
            userMessage: blockLinks
              ? "Outbound links are blocked when early messages look like networking or sales. Please remove links and keep it dating-focused."
              : "Verami isn't for recruiting, job referrals, or professional networking. Please rephrase to keep it dating-focused.",
            reasons: score.reasons,
            signalId: signal.id
          });
          return;
        }
      }
    }

    if (getRiskEngineMode() !== "off") {
      const sentinelDecision = await evaluateAgentRisk({
        memberId: viewer.id,
        action: "message",
        text: trimmedBody,
        context: {
          matchId: match.id,
          source: "match_chat_send",
          riskAcknowledged: Boolean(payload.riskAcknowledged),
        },
        requestId: (req as any).requestId ?? null,
      });
      if (sentinelDecision.decision === "challenge" || sentinelDecision.decision === "block") {
        await recordMessagingInterstitial({
          memberId: viewer.id,
          riskDecisionId: sentinelDecision.id,
          action: "shown",
          requestId: (req as any).requestId ?? null,
        });
      }
      if (sentinelDecision.decision === "block" && sentinelDecision.enforced) {
        res.status(422).json({
          ok: false,
          error: "message_blocked_safety",
          code: "MESSAGE_BLOCKED_SAFETY",
          userMessage:
            "This message needs to stay off Verami. Please remove risky links, payment requests, or unsafe instructions.",
          reasons: sentinelDecision.reasons,
          remediations: sentinelDecision.remediations,
          riskDecisionId: sentinelDecision.id,
        });
        return;
      }
      if (
        sentinelDecision.decision === "challenge" &&
        sentinelDecision.enforced &&
        !payload.riskAcknowledged
      ) {
        res.status(409).json({
          ok: false,
          error: "message_requires_safety_confirmation",
          code: "MESSAGE_REQUIRES_SAFETY_CONFIRMATION",
          userMessage: "Review this safety note before sending.",
          reasons: sentinelDecision.reasons,
          remediations: sentinelDecision.remediations,
          riskDecisionId: sentinelDecision.id,
        });
        return;
      }
      if (payload.riskAcknowledged && payload.riskDecisionId) {
        await recordMessagingInterstitial({
          memberId: viewer.id,
          riskDecisionId: payload.riskDecisionId,
          action: "bypassed",
          requestId: (req as any).requestId ?? null,
        });
      }
    }

    const now = new Date();
    const sendResult = await prisma.$transaction(async (tx) => {
      const otherMemberId = match.a === viewer.id ? match.b : match.a;
      if (!otherMemberId) return { error: "not_part_of_match" as const };
      await lockMemberPair(tx, viewer.id, otherMemberId);
      if (await memberPairIsBlocked(viewer.id, otherMemberId, tx)) return { error: "chat_not_ready" as const };
      await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "matches" WHERE "id" = ${match.id}::uuid FOR UPDATE
      `;
      const currentMatch = await tx.match.findUnique({ where: { id: match.id } });
      if (!currentMatch || (currentMatch.a !== viewer.id && currentMatch.b !== viewer.id)) {
        return { error: "not_part_of_match" as const };
      }
      const currentViewerIsA = currentMatch.a === viewer.id;
      const currentYouConfirmed = Boolean(
        currentViewerIsA ? currentMatch.aChatConfirmedAt : currentMatch.bChatConfirmedAt,
      );
      const currentThemConfirmed = Boolean(
        currentViewerIsA ? currentMatch.bChatConfirmedAt : currentMatch.aChatConfirmedAt,
      );
      if (!(currentYouConfirmed && currentThemConfirmed)) {
        return { error: "chat_not_ready" as const };
      }

      if (payload.clientRequestId) {
        const existing = await tx.matchMessage.findUnique({ where: { matchId_senderId_clientRequestId: { matchId: currentMatch.id, senderId: viewer.id, clientRequestId: payload.clientRequestId } } });
        if (existing) {
          if (existing.body !== trimmedBody) return { error: "request_id_reused" as const };
          return { message: existing, isFirstMessage: false };
        }
      }
      const currentPriorCount = await tx.matchMessage.count({ where: { matchId: currentMatch.id } });
      if (isIntroWindowClosed(currentMatch, currentPriorCount > 0, now)) {
        if (currentMatch.status !== "chat_closed") {
          await tx.match.update({
            where: { id: currentMatch.id },
            data: { status: "chat_closed" },
          });
        }
        return {
          error: "chat_window_closed" as const,
          closesAt: currentMatch.closesAt,
        };
      }

      if (!currentMatch.chatOpenedAt) {
        await tx.match.update({
          where: { id: currentMatch.id },
          data: { chatOpenedAt: now, status: "chat_open" },
        });
      }

      const created = await tx.matchMessage.create({
        data: {
          matchId: currentMatch.id,
          senderId: viewer.id,
          body: trimmedBody,
          clientRequestId: payload.clientRequestId,
          createdAt: now,
        },
      });

      await emitMessageReceived(tx, {
        messageId: created.id,
        matchId: currentMatch.id,
        senderId: viewer.id,
        createdAt: now.toISOString(),
      });

      if (currentPriorCount === 0) {
        const warmIntroAction = await tx.conciergeAction.findFirst({
          where: {
            targetType: "match",
            targetId: currentMatch.id,
            actionType: WARM_INTRO_ACTION_TYPE,
            workflowStatus: "ready",
          },
          orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
          select: {
            id: true,
            targetType: true,
            targetId: true,
            actionType: true,
            status: true,
            workflowStatus: true,
            summary: true,
          },
        });

        if (warmIntroAction) {
          const existingChatStartedAudit = await tx.adminAudit.findFirst({
            where: {
              action: "concierge_intro.chat_started",
              entityType: "concierge_action",
              entityId: warmIntroAction.id,
            },
            select: { id: true },
          });

          if (!existingChatStartedAudit) {
            await tx.adminAudit.create({
              data: {
                actor: `member:${viewer.id}`,
                action: "concierge_intro.chat_started",
                entityType: "concierge_action",
                entityId: warmIntroAction.id,
                after: {
                  targetType: warmIntroAction.targetType,
                  targetId: warmIntroAction.targetId,
                  actionType: warmIntroAction.actionType,
                  status: warmIntroAction.status,
                  workflowStatus: warmIntroAction.workflowStatus,
                  summary: warmIntroAction.summary,
                  messageId: created.id,
                  senderId: viewer.id,
                  startedAt: now.toISOString(),
                } as any,
                notes: `first message sent after warm intro | matchId=${match.id}`,
              },
            });
          }
        }
      }

      return { message: created, isFirstMessage: currentPriorCount === 0 };
    });

    if ("error" in sendResult) {
      if (sendResult.error === "request_id_reused") { res.status(409).json({ userMessage: "This send request was already used. Please send your edited message again." }); return; }
      if (sendResult.error === "chat_window_closed") {
        res.status(410).json({
          ok: false,
          error: "chat_window_closed",
          code: "CHAT_WINDOW_CLOSED",
          userMessage: "This intro window expired before the first message. Wait for the next match drop.",
          closesAt: sendResult.closesAt ? sendResult.closesAt.toISOString() : null,
        });
        return;
      }
      res.status(403).json({ ok: false, error: sendResult.error });
      return;
    }

    const message = sendResult.message;
    if (sendResult.isFirstMessage) {
      await recordMatchRankingOutcomeForUsers({
        userIds: [match.a, match.b],
        type: "first_message_sent",
        meta: { matchId: match.id, messageId: message.id },
        requestId: (req as any).requestId ?? null,
      });
    }

    res.json({
      ok: true,
      message: {
        id: message.id,
        senderId: message.senderId,
        body: message.body,
        createdAt: message.createdAt.toISOString(),
        isYou: true,
      },
    });
  } catch (error) {
    console.error("chat message send error", error);
    res.status(500).json({ ok: false, error: "chat_message_failed" });
  }
  },
);
