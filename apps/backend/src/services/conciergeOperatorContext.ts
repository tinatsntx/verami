import { prisma } from "../db/prisma";
import { resolveMembershipTier } from "./membershipTier";
import { isPhoneVerified } from "./phoneVerificationState";
import { getFaceCheckState } from "./faceCheck";
import { getChemistryState } from "./chemistry";
import { buildMatchOperatingMetricsForUser } from "./matchOperatingMetrics";
import {
  buildMemberActionPlan,
  buildMemberOperatorContext,
  type MemberActionPlan,
} from "./memberActionPlan";

type JsonRecord = Record<string, unknown>;
type TierLabel = "FREE_CORE" | "FOUNDING" | "MEMBER";

export type ConciergeSnapshotSummary = {
  relationshipIntent: string | null;
  ageRange: { min: number | null; max: number | null } | null;
  distanceKm: number | null;
  values: string[];
  interests: string[];
  dealbreakers: string[];
  politicsConsent: boolean;
  politics: {
    leaning: string;
    importance: string;
    openness: string;
  } | null;
};

export type ConciergeOperatorMatchItem = {
  matchId: string;
  partnerId: string | null;
  partnerName: string;
  status: string;
  introWindowClosed: boolean;
  unread: boolean;
  lastMessage: {
    id: string;
    text: string;
    createdAt: string;
  } | null;
};

export type ConciergeOperatorSupport = {
  user: {
    id: string;
    email: string | null;
    displayName: string;
    intakeStatus: "not_started" | "in_progress" | "submitted";
    launchMode: string | null;
    planStatus: string;
    membershipActiveUntil: string | null;
    membershipSource: string | null;
    phoneVerified: boolean;
    selfieStatus: string;
    rcfaStatus: string;
    moderationState: string | null;
  };
  tierLabel: TierLabel;
  profileReadinessPercent: number;
  snapshotSummary: ConciergeSnapshotSummary;
  counts: {
    unreadMessages: number;
    newMatches: number;
  };
  matchItems: ConciergeOperatorMatchItem[];
  dateStakes: {
    pendingCount: number;
    activeCount: number;
  };
  faceCheck: Awaited<ReturnType<typeof getFaceCheckState>>;
  chemistry: Awaited<ReturnType<typeof getChemistryState>>;
  operatingMetrics: Awaited<ReturnType<typeof buildMatchOperatingMetricsForUser>>;
};

function asRecord(value: unknown): JsonRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as JsonRecord;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") {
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
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function normalizeSelfieStatus(value: string | null | undefined): string {
  const normalized = (value ?? "").trim().toLowerCase();
  return normalized.length ? normalized : "none";
}

function formatTierLabel(tier: "FREE" | "FOUNDING_VERIFIED" | "VERIFIED"): TierLabel {
  if (tier === "FOUNDING_VERIFIED") {
    return "FOUNDING";
  }
  if (tier === "VERIFIED") {
    return "MEMBER";
  }
  return "FREE_CORE";
}

function parsePositiveInt(value: string | undefined): number | null {
  if (typeof value !== "string") {
    return null;
  }
  const parsed = Number.parseInt(value.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

function getProfilePhotoLimit(tierLabel: TierLabel): number {
  const envValue =
    tierLabel === "FREE_CORE"
      ? process.env.PROFILE_PHOTO_LIMIT_FREE
      : tierLabel === "FOUNDING"
      ? process.env.PROFILE_PHOTO_LIMIT_FOUNDING
      : process.env.PROFILE_PHOTO_LIMIT_MEMBER;
  const parsed = parsePositiveInt(envValue);
  if (parsed != null) {
    return parsed;
  }
  if (tierLabel === "FREE_CORE") return 3;
  if (tierLabel === "FOUNDING") return 6;
  return 9;
}

function asProfilePhotos(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

export function buildConciergeSnapshotSummary(mapValue: JsonRecord): ConciergeSnapshotSummary {
  const politicsRaw = asRecord(mapValue.politics);
  const ageMinRaw = mapValue.age_min;
  const ageMaxRaw = mapValue.age_max;
  const ageMin = typeof ageMinRaw === "number" && Number.isFinite(ageMinRaw) ? Math.round(ageMinRaw) : null;
  const ageMax = typeof ageMaxRaw === "number" && Number.isFinite(ageMaxRaw) ? Math.round(ageMaxRaw) : null;
  const distanceRaw = mapValue.distance_km;
  const distanceKm = typeof distanceRaw === "number" && Number.isFinite(distanceRaw) ? Math.round(distanceRaw) : null;
  const values = asStringArray(mapValue.values).slice(0, 4);
  const interests = asStringArray(mapValue.interests).slice(0, 4);
  const mustNot = asStringArray(asRecord(mapValue.dealbreakers).must_not).slice(0, 4);

  const politicalLeaningRaw = asString(politicsRaw.leaning);
  const politicalImportanceRaw = asString(politicsRaw.importance);
  const politicalOpennessRaw = asString(politicsRaw.openness);

  const politics =
    politicalLeaningRaw || politicalImportanceRaw || politicalOpennessRaw
      ? {
          leaning: politicalLeaningRaw ?? "prefer_not",
          importance: politicalImportanceRaw ?? "not_important",
          openness: politicalOpennessRaw ?? "prefer_not",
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

export function deriveConciergeDisplayName(profileName: string | null | undefined, email: string | null | undefined): string {
  if (typeof profileName === "string" && profileName.trim().length > 0) {
    return profileName.trim();
  }
  if (typeof email === "string") {
    const localPart = email.split("@", 1)[0]?.trim();
    if (localPart && localPart.length > 0) {
      return localPart;
    }
  }
  return "Member";
}

function isMissingKnownTable(error: unknown, tableTokens: string[]): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const candidate = error as { code?: unknown; message?: unknown; meta?: JsonRecord };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  const table = typeof candidate.meta?.table === "string" ? candidate.meta.table.toLowerCase() : "";
  const message = typeof candidate.message === "string" ? candidate.message.toLowerCase() : "";
  const hasToken = tableTokens.some((token) => table.includes(token) || message.includes(token));
  if (!hasToken) {
    return false;
  }
  if (code === "P2021") {
    return true;
  }
  return message.includes("does not exist") || message.includes("not found");
}

function isMissingDateStakeTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ["datestake", "date_stakes"]);
}

function isMissingRcfaTableError(error: unknown): boolean {
  return isMissingKnownTable(error, ["rcfa_assessment_results", "rcfaassessmentresult"]);
}

export async function buildConciergeOperatorContext(params: {
  userId: string;
  selectedActionKey?: string | null;
}): Promise<{
  actionPlan: MemberActionPlan;
  context: Record<string, unknown>;
  support: ConciergeOperatorSupport;
}> {
  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: {
      id: true,
      email: true,
      intakeComplete: true,
      createdAt: true,
      verificationRefreshedAt: true,
      planStatus: true,
      membershipActiveUntil: true,
      membershipSource: true,
      paypalSubscriptionId: true,
      phoneVerified: true,
      phoneVerifiedAt: true,
      selfieStatus: true,
      launchMode: true,
      moderationState: true,
      rcfaStatus: true,
      chemistryTags: true,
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
        },
      },
      phoneVerification: {
        select: {
          verifiedAt: true,
        },
      },
    },
  });

  if (!user) {
    throw new Error("user_not_found");
  }

  const valuesMap = asRecord(user.valuesMap?.map);
  const snapshotSummary = buildConciergeSnapshotSummary(valuesMap);
  const hasIntakeSignals =
    Boolean(user.profile) ||
    Boolean(valuesMap.city) ||
    Boolean(valuesMap.relationship_intent) ||
    asStringArray(valuesMap.values).length > 0 ||
    asStringArray(valuesMap.interests).length > 0;
  const intakeStatus = user.intakeComplete ? "submitted" : hasIntakeSignals ? "in_progress" : "not_started";
  const selfieStatus = normalizeSelfieStatus(user.selfieStatus);
  const phoneVerified = isPhoneVerified({
    phoneVerified: user.phoneVerified,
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
  const photoValues = asProfilePhotos(user.profile?.photos);
  const hasBio = Boolean(user.profile?.bio && user.profile.bio.trim().length > 0);
  const profileReadinessPercent = computeProfileReadiness({
    displayName: user.profile?.displayName ?? null,
    hasBio,
    hasLocation: Boolean(asString(valuesMap.city) || asString(valuesMap.state)),
    hasIntent: Boolean(snapshotSummary.relationshipIntent),
    hasInterestsOrValues: snapshotSummary.values.length > 0 || snapshotSummary.interests.length > 0,
    hasAgePrefs:
      typeof user.preferences?.ageMin === "number" ||
      typeof user.preferences?.ageMax === "number" ||
      Boolean(snapshotSummary.ageRange),
    phoneVerified,
    selfieApproved: selfieStatus === "approved",
  });

  const matchRows = await prisma.match.findMany({
    where: {
      OR: [{ a: params.userId }, { b: params.userId }],
    },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      a: true,
      b: true,
      status: true,
      createdAt: true,
      closesAt: true,
      userA: {
        select: {
          email: true,
          profile: {
            select: {
              displayName: true,
            },
          },
        },
      },
      userB: {
        select: {
          email: true,
          profile: {
            select: {
              displayName: true,
            },
          },
        },
      },
      messages: {
        orderBy: { createdAt: "desc" },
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

  const matchItems = matchRows.map((match) => {
    const partner = match.a === params.userId ? match.userB : match.userA;
    const partnerId = match.a === params.userId ? match.b : match.a;
    const partnerName = deriveConciergeDisplayName(partner?.profile?.displayName ?? null, partner?.email ?? null);
    const lastMessage = match.messages[0];
    const unread = Boolean(lastMessage && lastMessage.senderId !== params.userId);
    const introWindowClosed = Boolean(match.closesAt && match.closesAt <= new Date() && !lastMessage);
    return {
      matchId: match.id,
      partnerId,
      partnerName,
      status: match.status ?? "unknown",
      introWindowClosed,
      unread,
      lastMessage: lastMessage
        ? {
            id: lastMessage.id,
            text: lastMessage.body,
            createdAt: lastMessage.createdAt.toISOString(),
          }
        : null,
    };
  });

  const counts = {
    unreadMessages: matchItems.reduce((count, item) => count + (item.unread ? 1 : 0), 0),
    newMatches: matchItems.reduce((count, item) => count + (item.status === "chat_pending" ? 1 : 0), 0),
  };

  let dateStakes = {
    pendingCount: 0,
    activeCount: 0,
  };
  try {
    const [pendingCount, activeCount] = await Promise.all([
      prisma.dateStake.count({
        where: {
          OR: [{ initiatorId: params.userId }, { counterpartId: params.userId }],
          status: "pending",
        },
      }),
      prisma.dateStake.count({
        where: {
          OR: [{ initiatorId: params.userId }, { counterpartId: params.userId }],
          status: { in: ["authorized", "released_one", "released_both"] },
        },
      }),
    ]);
    dateStakes = { pendingCount, activeCount };
  } catch (error) {
    if (!isMissingDateStakeTableError(error)) {
      throw error;
    }
  }

  let latestRcfa: {
    interpretability: "INTERPRETABLE" | "CAUTION" | "NOT_INTERPRETABLE";
    dataQualityScore: number;
    profileSummary: unknown;
  } | null = null;
  try {
    latestRcfa = await prisma.rcfaAssessmentResult.findFirst({
      where: { userId: params.userId },
      orderBy: { completedAt: "desc" },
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
    getFaceCheckState(params.userId),
    getChemistryState(params.userId),
    buildMatchOperatingMetricsForUser(params.userId),
  ]);

  const actionPlan = buildMemberActionPlan({
    intakeStatus,
    profileReadinessPercent,
    membershipTier: tierLabel,
    profile: {
      displayName: user.profile?.displayName ?? null,
      hasBio,
      photoCount: photoValues.length,
      photoLimit: getProfilePhotoLimit(tierLabel),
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
      profileSummary: latestRcfa?.profileSummary ?? null,
    },
    chemistry: {
      status: chemistry.status,
      hasInsights: chemistry.hasInsights,
      tagCount: Array.isArray(user.chemistryTags) ? user.chemistryTags.length : 0,
    },
    counts,
    matches: matchItems,
    dateStakes,
    behavior: operatingMetrics.personal,
  });

  return {
    actionPlan,
    context: buildMemberOperatorContext({
      actionPlan,
      counts,
      dateStakes,
      selectedActionKey: params.selectedActionKey ?? null,
    }),
    support: {
      user: {
        id: user.id,
        email: user.email ?? null,
        displayName: deriveConciergeDisplayName(user.profile?.displayName ?? null, user.email),
        intakeStatus,
        launchMode: user.launchMode ?? null,
        planStatus: user.planStatus,
        membershipActiveUntil: user.membershipActiveUntil?.toISOString() ?? null,
        membershipSource: user.membershipSource ?? null,
        phoneVerified,
        selfieStatus,
        rcfaStatus: user.rcfaStatus,
        moderationState: user.moderationState ?? null,
      },
      tierLabel,
      profileReadinessPercent,
      snapshotSummary,
      counts,
      matchItems,
      dateStakes,
      faceCheck,
      chemistry,
      operatingMetrics,
    },
  };
}
