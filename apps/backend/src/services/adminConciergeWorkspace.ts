import { type Prisma } from "../prismaClient";
import { prisma } from "../db/prisma";
import {
  buildConciergeOperatorContext,
  buildConciergeSnapshotSummary,
  deriveConciergeDisplayName,
  type ConciergeSnapshotSummary,
} from "./conciergeOperatorContext";
import { resolveMembershipTier } from "./membershipTier";
import { isPhoneVerified } from "./phoneVerificationState";

type WorkspaceParams = {
  memberId?: string | null;
  matchId?: string | null;
};

type QueueMember = {
  id: string;
  displayName: string;
  email: string | null;
  city: string | null;
  state: string | null;
  membershipTier: "FREE_CORE" | "FOUNDING" | "MEMBER";
  verificationLabel: string;
  activeConversationCount: number;
  pendingPlanCount: number;
  cooledConversationCount: number;
  relatedMatchId: string | null;
};

type QueueMatch = {
  matchId: string;
  label: string;
  status: string;
  lastActivityAt: string | null;
  messageCount: number;
  planStatus: string | null;
  stakeStatus: string | null;
};

type MatchFeedbackSummary = {
  memberId: string | null;
  memberName: string;
  submittedAt: string;
  followUpInterest: "yes" | "maybe" | "no" | null;
  connection: number | null;
  logistics: number | null;
  feltSafe: number | null;
  notes: string | null;
};

type MatchPlanSummary = {
  id: string;
  status: string;
  activity: string | null;
  venue: string | null;
  startsAt: string | null;
  isPast: boolean;
  feedbacks: MatchFeedbackSummary[];
};

type MatchStakeSummary = {
  id: string;
  status: string;
  amountCents: number;
  currency: string;
  graceWindowHours: number;
  ruleOutcome: string | null;
  authorizedAt: string | null;
  releasedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type MemberOutcomeHighlight = {
  matchId: string;
  partnerName: string;
  planStartsAt: string | null;
  submittedAt: string;
  followUpInterest: "yes" | "maybe" | "no" | null;
  connection: number | null;
  logistics: number | null;
  feltSafe: number | null;
  notes: string | null;
};

type MemberRelatedMatch = {
  matchId: string;
  partnerId: string | null;
  partnerName: string;
  status: string;
  lastActivityAt: string | null;
  introWindowClosed: boolean;
  unread: boolean;
  messageCount: number;
  plan: MatchPlanSummary | null;
  dateStake: MatchStakeSummary | null;
};

type MemberDossier = {
  member: {
    id: string;
    displayName: string;
    email: string | null;
    city: string | null;
    state: string | null;
    bio: string | null;
    launchMode: string | null;
    intakeStatus: "not_started" | "in_progress" | "submitted";
    membershipTier: "FREE_CORE" | "FOUNDING" | "MEMBER";
    planStatus: string;
    membershipActiveUntil: string | null;
    membershipSource: string | null;
    verificationLabel: string;
    phoneVerified: boolean;
    selfieStatus: string;
    faceCheckStatus: string;
    moderationState: string | null;
    profileReadinessPercent: number;
  };
  snapshotSummary: ConciergeSnapshotSummary;
  relationshipProfile: {
    band: "FOUNDATION" | "GROWING" | "HIGH_SIGNAL";
    overallScore: number;
    trustScore: number;
    outcomeScore: number;
    summaryBullets: string[];
    behavior: {
      activeDays30: number;
      chatsOpened30: number;
      messagesSent30: number;
      successfulDates90: number;
      noShowOrFailedDates90: number;
      reportsAgainst90: number;
      outcomeScore: number;
    };
  };
  counts: {
    totalMatches: number;
    activeConversationCount: number;
    cooledConversationCount: number;
    pendingPlanCount: number;
    pendingReflectionCount: number;
    unreadMatches: number;
    reportsAgainst90: number;
    openModerationCases: number;
  };
  flags: string[];
  nextBestActions: Array<{
    key: string;
    title: string;
    detail: string;
    conciergeMode: string;
    ctaPath: string;
  }>;
  recentOutcomeHighlights: MemberOutcomeHighlight[];
  relatedMatches: MemberRelatedMatch[];
};

type MatchParticipant = {
  id: string;
  displayName: string;
  email: string | null;
  age: number | null;
  city: string | null;
  state: string | null;
  membershipTier: "FREE_CORE" | "FOUNDING" | "MEMBER";
  verificationLabel: string;
  phoneVerified: boolean;
  selfieStatus: string;
  moderationState: string | null;
  snapshotSummary: ConciergeSnapshotSummary;
};

type MatchDossier = {
  match: {
    matchId: string;
    status: string;
    createdAt: string;
    chatOpenedAt: string | null;
    closesAt: string | null;
    introWindowClosed: boolean;
    lastActivityAt: string | null;
  };
  members: MatchParticipant[];
  conversation: {
    messageCount: number;
    reciprocalExchange: boolean;
    lastMessage: {
      senderId: string;
      senderName: string;
      text: string;
      createdAt: string;
    } | null;
  };
  plan: MatchPlanSummary | null;
  dateStake: MatchStakeSummary | null;
  safety: {
    pairReportCount: number;
    openModerationCases: number;
  };
};

export type AdminConciergeWorkspace = {
  generatedAt: string;
  queue: {
    members: QueueMember[];
    matches: QueueMatch[];
  };
  selectedMemberId: string | null;
  selectedMatchId: string | null;
  member: MemberDossier | null;
  match: MatchDossier | null;
};

type RichMatchRecord = Prisma.MatchGetPayload<{
  select: {
    id: true;
    status: true;
    createdAt: true;
    chatOpenedAt: true;
    closesAt: true;
    a: true;
    b: true;
    userA: {
      select: {
        id: true;
        email: true;
        planStatus: true;
        membershipActiveUntil: true;
        membershipSource: true;
        phoneVerified: true;
        phoneVerifiedAt: true;
        selfieStatus: true;
        moderationState: true;
        profile: {
          select: {
            displayName: true;
            birthdate: true;
            bio: true;
          };
        };
        valuesMap: {
          select: {
            map: true;
          };
        };
        phoneVerification: {
          select: {
            verifiedAt: true;
          };
        };
      };
    };
    userB: {
      select: {
        id: true;
        email: true;
        planStatus: true;
        membershipActiveUntil: true;
        membershipSource: true;
        phoneVerified: true;
        phoneVerifiedAt: true;
        selfieStatus: true;
        moderationState: true;
        profile: {
          select: {
            displayName: true;
            birthdate: true;
            bio: true;
          };
        };
        valuesMap: {
          select: {
            map: true;
          };
        };
        phoneVerification: {
          select: {
            verifiedAt: true;
          };
        };
      };
    };
    messages: {
      orderBy: {
        createdAt: "desc";
      };
      take: 6;
      select: {
        id: true;
        senderId: true;
        body: true;
        createdAt: true;
      };
    };
    dateStakes: {
      orderBy: {
        updatedAt: "desc";
      };
      take: 1;
      select: {
        id: true;
        status: true;
        amountCents: true;
        currency: true;
        graceWindowHours: true;
        ruleOutcome: true;
        authorizedAt: true;
        releasedAt: true;
        completedAt: true;
        createdAt: true;
        updatedAt: true;
      };
    };
    dates: {
      orderBy: {
        startsAt: "desc";
      };
      take: 1;
      select: {
        id: true;
        status: true;
        activity: true;
        venue: true;
        startsAt: true;
        feedbacks: {
          orderBy: {
            createdAt: "desc";
          };
          take: 6;
          select: {
            fromUser: true;
            scores: true;
            notes: true;
            createdAt: true;
          };
        };
      };
    };
  };
}>;

const QUEUE_MATCH_LIMIT = 8;
const MEMBER_MATCH_LIMIT = 8;
const COOLED_ACTIVITY_DAYS = 4;

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function normalizeFeedbackInterest(value: unknown): "yes" | "maybe" | "no" | null {
  const normalized = asString(value)?.toLowerCase() ?? null;
  if (normalized === "yes" || normalized === "maybe" || normalized === "no") {
    return normalized;
  }
  return null;
}

function normalizeFeedbackScore(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  const rounded = Math.round(value);
  return rounded >= 1 && rounded <= 5 ? rounded : null;
}

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function computeAge(value: Date | null | undefined): number | null {
  if (!value) {
    return null;
  }
  const birthdate = new Date(value);
  if (Number.isNaN(birthdate.getTime())) {
    return null;
  }
  const today = new Date();
  let age = today.getFullYear() - birthdate.getFullYear();
  const monthDiff = today.getMonth() - birthdate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthdate.getDate())) {
    age -= 1;
  }
  return age > 0 ? age : null;
}

function isPastPlan(startsAt: Date | null | undefined): boolean {
  return Boolean(startsAt && startsAt.getTime() < Date.now());
}

function hasReciprocalMessages(messages: RichMatchRecord["messages"]): boolean {
  const senderIds = new Set(messages.map((message) => message.senderId));
  return senderIds.size >= 2;
}

function computeLastActivityAt(match: RichMatchRecord): Date {
  const candidates = [
    match.messages[0]?.createdAt ?? null,
    match.dateStakes[0]?.updatedAt ?? null,
    match.dates[0]?.feedbacks[0]?.createdAt ?? null,
    match.dates[0]?.startsAt ?? null,
    match.chatOpenedAt ?? null,
    match.createdAt,
  ].filter((value): value is Date => Boolean(value));

  return candidates.sort((left, right) => right.getTime() - left.getTime())[0] ?? match.createdAt;
}

function isCooled(lastActivityAt: Date | null): boolean {
  if (!lastActivityAt) {
    return false;
  }
  const diffDays = (Date.now() - lastActivityAt.getTime()) / (1000 * 60 * 60 * 24);
  return diffDays >= COOLED_ACTIVITY_DAYS;
}

function formatMembershipTier(record: {
  planStatus: string | null;
  membershipActiveUntil: Date | null;
  membershipSource: string | null;
}): "FREE_CORE" | "FOUNDING" | "MEMBER" {
  const tier = resolveMembershipTier({
    planStatus: record.planStatus ?? undefined,
    membershipActiveUntil: record.membershipActiveUntil ?? undefined,
    membershipSource: record.membershipSource as any,
    paypalPlanId: null,
  });
  if (tier === "FOUNDING_VERIFIED") {
    return "FOUNDING";
  }
  if (tier === "VERIFIED") {
    return "MEMBER";
  }
  return "FREE_CORE";
}

function formatVerificationLabel(record: {
  phoneVerified: boolean;
  phoneVerifiedAt: Date | null;
  phoneVerification: { verifiedAt: Date | null } | null;
  selfieStatus: string | null;
}): string {
  const phoneOk = isPhoneVerified({
    phoneVerified: record.phoneVerified,
    phoneVerifiedAt: record.phoneVerifiedAt,
    phoneVerification: record.phoneVerification,
  });
  const selfie = (record.selfieStatus ?? "none").trim().toLowerCase();
  if (phoneOk && selfie === "approved") {
    return "Phone + selfie verified";
  }
  if (phoneOk) {
    return "Phone verified";
  }
  if (selfie === "approved") {
    return "Selfie approved";
  }
  if (selfie === "pending") {
    return "Selfie review pending";
  }
  return "Verification incomplete";
}

function serializeFeedbacks(
  feedbacks: RichMatchRecord["dates"][number]["feedbacks"],
  nameByUserId: Map<string, string>,
): MatchFeedbackSummary[] {
  const seen = new Set<string>();
  const items: MatchFeedbackSummary[] = [];
  for (const feedback of feedbacks) {
    const key = feedback.fromUser ?? `unknown-${feedback.createdAt.toISOString()}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const scores = asRecord(feedback.scores);
    items.push({
      memberId: feedback.fromUser ?? null,
      memberName: feedback.fromUser ? nameByUserId.get(feedback.fromUser) ?? "Member" : "Member",
      submittedAt: feedback.createdAt.toISOString(),
      followUpInterest: normalizeFeedbackInterest(scores.followUpInterest),
      connection: normalizeFeedbackScore(scores.connection),
      logistics: normalizeFeedbackScore(scores.logistics),
      feltSafe: normalizeFeedbackScore(scores.feltSafe),
      notes: asString(feedback.notes),
    });
  }
  return items;
}

function serializePlan(match: RichMatchRecord): MatchPlanSummary | null {
  const plan = match.dates[0];
  if (!plan) {
    return null;
  }
  const nameByUserId = new Map<string, string>();
  if (match.a) {
    nameByUserId.set(match.a, deriveConciergeDisplayName(match.userA?.profile?.displayName ?? null, match.userA?.email ?? null));
  }
  if (match.b) {
    nameByUserId.set(match.b, deriveConciergeDisplayName(match.userB?.profile?.displayName ?? null, match.userB?.email ?? null));
  }
  return {
    id: plan.id,
    status: plan.status ?? "unknown",
    activity: plan.activity ?? null,
    venue: plan.venue ?? null,
    startsAt: toIso(plan.startsAt),
    isPast: isPastPlan(plan.startsAt),
    feedbacks: serializeFeedbacks(plan.feedbacks, nameByUserId),
  };
}

function serializeStake(match: RichMatchRecord): MatchStakeSummary | null {
  const stake = match.dateStakes[0];
  if (!stake) {
    return null;
  }
  return {
    id: stake.id,
    status: stake.status,
    amountCents: stake.amountCents,
    currency: stake.currency,
    graceWindowHours: stake.graceWindowHours,
    ruleOutcome: stake.ruleOutcome ?? null,
    authorizedAt: toIso(stake.authorizedAt),
    releasedAt: toIso(stake.releasedAt),
    completedAt: toIso(stake.completedAt),
    createdAt: stake.createdAt.toISOString(),
    updatedAt: stake.updatedAt.toISOString(),
  };
}

function buildParticipant(
  user: RichMatchRecord["userA"] | RichMatchRecord["userB"] | null,
): MatchParticipant | null {
  if (!user) {
    return null;
  }
  const mapValue = asRecord(user.valuesMap?.map);
  return {
    id: user.id,
    displayName: deriveConciergeDisplayName(user.profile?.displayName ?? null, user.email ?? null),
    email: user.email ?? null,
    age: computeAge(user.profile?.birthdate ?? null),
    city: asString(mapValue.city),
    state: asString(mapValue.state),
    membershipTier: formatMembershipTier(user),
    verificationLabel: formatVerificationLabel(user),
    phoneVerified: isPhoneVerified({
      phoneVerified: user.phoneVerified,
      phoneVerifiedAt: user.phoneVerifiedAt,
      phoneVerification: user.phoneVerification,
    }),
    selfieStatus: (user.selfieStatus ?? "none").trim().toLowerCase(),
    moderationState: user.moderationState ?? null,
    snapshotSummary: buildConciergeSnapshotSummary(mapValue),
  };
}

function buildQueueMembers(matches: RichMatchRecord[]): QueueMember[] {
  const items = new Map<string, QueueMember>();

  for (const match of matches) {
    const plan = serializePlan(match);
    const lastActivityAt = computeLastActivityAt(match);
    const messageCount = match.messages.length;
    const participants = [buildParticipant(match.userA), buildParticipant(match.userB)].filter(
      (value): value is MatchParticipant => Boolean(value),
    );

    for (const participant of participants) {
      const current = items.get(participant.id) ?? {
        id: participant.id,
        displayName: participant.displayName,
        email: participant.email,
        city: participant.city,
        state: participant.state,
        membershipTier: participant.membershipTier,
        verificationLabel: participant.verificationLabel,
        activeConversationCount: 0,
        pendingPlanCount: 0,
        cooledConversationCount: 0,
        relatedMatchId: match.id,
      };

      if (match.status === "chat_open" && messageCount > 0) {
        current.activeConversationCount += 1;
      }
      if (plan && !plan.isPast) {
        current.pendingPlanCount += 1;
      }
      if (match.status === "chat_open" && messageCount > 0 && isCooled(lastActivityAt)) {
        current.cooledConversationCount += 1;
      }
      if (!current.relatedMatchId) {
        current.relatedMatchId = match.id;
      }

      items.set(participant.id, current);
    }
  }

  return Array.from(items.values()).sort((left, right) => {
    if (right.activeConversationCount !== left.activeConversationCount) {
      return right.activeConversationCount - left.activeConversationCount;
    }
    if (right.pendingPlanCount !== left.pendingPlanCount) {
      return right.pendingPlanCount - left.pendingPlanCount;
    }
    return left.displayName.localeCompare(right.displayName);
  });
}

function buildQueueMatches(matches: RichMatchRecord[]): QueueMatch[] {
  return matches
    .map((match) => {
      const memberA = buildParticipant(match.userA);
      const memberB = buildParticipant(match.userB);
      return {
        matchId: match.id,
        label: `${memberA?.displayName ?? "Member"} + ${memberB?.displayName ?? "Member"}`,
        status: match.status ?? "unknown",
        lastActivityAt: computeLastActivityAt(match).toISOString(),
        messageCount: match.messages.length,
        planStatus: match.dates[0]?.status ?? null,
        stakeStatus: match.dateStakes[0]?.status ?? null,
      };
    })
    .sort((left, right) => {
      const leftTime = left.lastActivityAt ? new Date(left.lastActivityAt).getTime() : 0;
      const rightTime = right.lastActivityAt ? new Date(right.lastActivityAt).getTime() : 0;
      return rightTime - leftTime;
    });
}

async function loadMatchRecords(params: { userId?: string; matchId?: string; take?: number }): Promise<RichMatchRecord[]> {
  const where: Prisma.MatchWhereInput[] = [];
  if (params.userId) {
    where.push({ OR: [{ a: params.userId }, { b: params.userId }] });
  }
  if (params.matchId) {
    where.push({ id: params.matchId });
  }

  return prisma.match.findMany({
    where: where.length ? { AND: where } : undefined,
    take: params.take ?? QUEUE_MATCH_LIMIT,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      createdAt: true,
      chatOpenedAt: true,
      closesAt: true,
      a: true,
      b: true,
      userA: {
        select: {
          id: true,
          email: true,
          planStatus: true,
          membershipActiveUntil: true,
          membershipSource: true,
          phoneVerified: true,
          phoneVerifiedAt: true,
          selfieStatus: true,
          moderationState: true,
          profile: {
            select: {
              displayName: true,
              birthdate: true,
              bio: true,
            },
          },
          valuesMap: {
            select: {
              map: true,
            },
          },
          phoneVerification: {
            select: {
              verifiedAt: true,
            },
          },
        },
      },
      userB: {
        select: {
          id: true,
          email: true,
          planStatus: true,
          membershipActiveUntil: true,
          membershipSource: true,
          phoneVerified: true,
          phoneVerifiedAt: true,
          selfieStatus: true,
          moderationState: true,
          profile: {
            select: {
              displayName: true,
              birthdate: true,
              bio: true,
            },
          },
          valuesMap: {
            select: {
              map: true,
            },
          },
          phoneVerification: {
            select: {
              verifiedAt: true,
            },
          },
        },
      },
      messages: {
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true,
          senderId: true,
          body: true,
          createdAt: true,
        },
      },
      dateStakes: {
        orderBy: { updatedAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          amountCents: true,
          currency: true,
          graceWindowHours: true,
          ruleOutcome: true,
          authorizedAt: true,
          releasedAt: true,
          completedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      },
      dates: {
        orderBy: { startsAt: "desc" },
        take: 1,
        select: {
          id: true,
          status: true,
          activity: true,
          venue: true,
          startsAt: true,
          feedbacks: {
            orderBy: { createdAt: "desc" },
            take: 6,
            select: {
              fromUser: true,
              scores: true,
              notes: true,
              createdAt: true,
            },
          },
        },
      },
    },
  });
}

async function buildMemberDossier(memberId: string): Promise<MemberDossier | null> {
  try {
    const operatorContext = await buildConciergeOperatorContext({ userId: memberId });
    const memberBasics = await prisma.user.findUnique({
      where: { id: memberId },
      select: {
        valuesMap: {
          select: {
            map: true,
          },
        },
        profile: {
          select: {
            bio: true,
          },
        },
        phoneVerifiedAt: true,
        phoneVerification: {
          select: {
            verifiedAt: true,
          },
        },
      },
    });
    const memberMatches = await loadMatchRecords({ userId: memberId, take: MEMBER_MATCH_LIMIT });
    const openModerationCases = await prisma.moderationCase.count({
      where: {
        subjectUserId: memberId,
        resolvedAt: null,
      },
    });

    const relatedMatches = memberMatches.map((match) => {
      const partner =
        match.a === memberId ? buildParticipant(match.userB) : buildParticipant(match.userA);
      const lastMessage = match.messages[0];
      const introWindowClosed = Boolean(match.closesAt && match.closesAt <= new Date() && !lastMessage);
      const lastActivityAt = computeLastActivityAt(match);
      return {
        matchId: match.id,
        partnerId: match.a === memberId ? match.b : match.a,
        partnerName: partner?.displayName ?? "Member",
        status: match.status ?? "unknown",
        lastActivityAt: lastActivityAt.toISOString(),
        introWindowClosed,
        unread: Boolean(lastMessage && lastMessage.senderId !== memberId),
        messageCount: match.messages.length,
        plan: serializePlan(match),
        dateStake: serializeStake(match),
      };
    });

    const recentOutcomeHighlights = relatedMatches
      .flatMap((match) =>
        (match.plan?.feedbacks ?? [])
          .filter((feedback) => feedback.memberId === memberId)
          .map((feedback) => ({
            matchId: match.matchId,
            partnerName: match.partnerName,
            planStartsAt: match.plan?.startsAt ?? null,
            submittedAt: feedback.submittedAt,
            followUpInterest: feedback.followUpInterest,
            connection: feedback.connection,
            logistics: feedback.logistics,
            feltSafe: feedback.feltSafe,
            notes: feedback.notes,
          })),
      )
      .sort((left, right) => new Date(right.submittedAt).getTime() - new Date(left.submittedAt).getTime())
      .slice(0, 3);

    const activeConversationCount = relatedMatches.filter(
      (match) => match.status === "chat_open" && match.messageCount > 0,
    ).length;
    const cooledConversationCount = relatedMatches.filter(
      (match) => match.status === "chat_open" && match.messageCount > 0 && isCooled(match.lastActivityAt ? new Date(match.lastActivityAt) : null),
    ).length;
    const pendingPlanCount = relatedMatches.filter((match) => match.plan && !match.plan.isPast).length;
    const pendingReflectionCount = relatedMatches.filter(
      (match) => match.plan?.isPast && (match.plan.feedbacks ?? []).every((feedback) => feedback.memberId !== memberId),
    ).length;
    const lowSafetyReflections = recentOutcomeHighlights.filter(
      (item) => typeof item.feltSafe === "number" && item.feltSafe <= 2,
    ).length;

    const flags: string[] = [];
    if (operatorContext.actionPlan.relationshipProfile.behavior.reportsAgainst90 > 0) {
      flags.push(`${operatorContext.actionPlan.relationshipProfile.behavior.reportsAgainst90} report signal(s) in the last 90 days`);
    }
    if (openModerationCases > 0) {
      flags.push(`${openModerationCases} open moderation case(s)`);
    }
    if (cooledConversationCount >= 2) {
      flags.push("Repeated cooled conversations");
    }
    if (lowSafetyReflections > 0) {
      flags.push("Low-safety private reflection on file");
    }

    const memberMapValue = asRecord(memberBasics?.valuesMap?.map);

    return {
      member: {
        id: operatorContext.support.user.id,
        displayName: operatorContext.support.user.displayName,
        email: operatorContext.support.user.email,
        city: asString(memberMapValue.city),
        state: asString(memberMapValue.state),
        bio: memberBasics?.profile?.bio ?? null,
        launchMode: operatorContext.support.user.launchMode,
        intakeStatus: operatorContext.support.user.intakeStatus,
        membershipTier: operatorContext.support.tierLabel,
        planStatus: operatorContext.support.user.planStatus,
        membershipActiveUntil: operatorContext.support.user.membershipActiveUntil,
        membershipSource: operatorContext.support.user.membershipSource,
        verificationLabel: formatVerificationLabel({
          phoneVerified: operatorContext.support.user.phoneVerified,
          phoneVerifiedAt: memberBasics?.phoneVerifiedAt ?? null,
          phoneVerification: memberBasics?.phoneVerification ?? null,
          selfieStatus: operatorContext.support.user.selfieStatus,
        }),
        phoneVerified: operatorContext.support.user.phoneVerified,
        selfieStatus: operatorContext.support.user.selfieStatus,
        faceCheckStatus: operatorContext.support.faceCheck.status,
        moderationState: operatorContext.support.user.moderationState,
        profileReadinessPercent: operatorContext.support.profileReadinessPercent,
      },
      snapshotSummary: operatorContext.support.snapshotSummary,
      relationshipProfile: {
        band: operatorContext.actionPlan.relationshipProfile.band,
        overallScore: operatorContext.actionPlan.relationshipProfile.overallScore,
        trustScore: operatorContext.actionPlan.relationshipProfile.trustScore,
        outcomeScore: operatorContext.actionPlan.relationshipProfile.outcomeScore,
        summaryBullets: operatorContext.actionPlan.relationshipProfile.summaryBullets,
        behavior: operatorContext.actionPlan.relationshipProfile.behavior,
      },
      counts: {
        totalMatches: relatedMatches.length,
        activeConversationCount,
        cooledConversationCount,
        pendingPlanCount,
        pendingReflectionCount,
        unreadMatches: operatorContext.support.counts.unreadMessages,
        reportsAgainst90: operatorContext.actionPlan.relationshipProfile.behavior.reportsAgainst90,
        openModerationCases,
      },
      flags,
      nextBestActions: operatorContext.actionPlan.nextBestActions.slice(0, 3).map((action) => ({
        key: action.key,
        title: action.title,
        detail: action.detail,
        conciergeMode: action.conciergeMode,
        ctaPath: action.ctaPath,
      })),
      recentOutcomeHighlights,
      relatedMatches,
    };
  } catch (error) {
    if (error instanceof Error && error.message === "user_not_found") {
      return null;
    }
    throw error;
  }
}

async function buildMatchDossier(matchId: string): Promise<MatchDossier | null> {
  const [match] = await loadMatchRecords({ matchId, take: 1 });
  if (!match) {
    return null;
  }

  const participants = [buildParticipant(match.userA), buildParticipant(match.userB)].filter(
    (value): value is MatchParticipant => Boolean(value),
  );
  const participantIds = participants.map((participant) => participant.id);
  const pairReportCount = participantIds.length
    ? await prisma.report.count({
        where: {
          reporter: { in: participantIds },
          reported: { in: participantIds },
        },
      })
    : 0;
  const openModerationCases = participantIds.length
    ? await prisma.moderationCase.count({
        where: {
          subjectUserId: { in: participantIds },
          resolvedAt: null,
        },
      })
    : 0;

  const lastMessage = match.messages[0];
  const nameById = new Map(participants.map((participant) => [participant.id, participant.displayName]));
  return {
    match: {
      matchId: match.id,
      status: match.status ?? "unknown",
      createdAt: match.createdAt.toISOString(),
      chatOpenedAt: toIso(match.chatOpenedAt),
      closesAt: toIso(match.closesAt),
      introWindowClosed: Boolean(match.closesAt && match.closesAt <= new Date() && !lastMessage),
      lastActivityAt: computeLastActivityAt(match).toISOString(),
    },
    members: participants,
    conversation: {
      messageCount: match.messages.length,
      reciprocalExchange: hasReciprocalMessages(match.messages),
      lastMessage: lastMessage
        ? {
            senderId: lastMessage.senderId,
            senderName: nameById.get(lastMessage.senderId) ?? "Member",
            text: lastMessage.body,
            createdAt: lastMessage.createdAt.toISOString(),
          }
        : null,
    },
    plan: serializePlan(match),
    dateStake: serializeStake(match),
    safety: {
      pairReportCount,
      openModerationCases,
    },
  };
}

export async function buildAdminConciergeWorkspace(params: WorkspaceParams): Promise<AdminConciergeWorkspace> {
  const queueMatches = await loadMatchRecords({ take: QUEUE_MATCH_LIMIT });
  const queue = {
    members: buildQueueMembers(queueMatches),
    matches: buildQueueMatches(queueMatches),
  };

  const queueMatchIds = new Set(queue.matches.map((item) => item.matchId));
  let selectedMatchId =
    params.matchId && params.matchId.trim().length > 0
      ? params.matchId.trim()
      : queue.matches[0]?.matchId ?? null;

  let selectedMatch = selectedMatchId ? queueMatches.find((match) => match.id === selectedMatchId) ?? null : null;
  if (selectedMatchId && !selectedMatch && !queueMatchIds.has(selectedMatchId)) {
    selectedMatch = (await loadMatchRecords({ matchId: selectedMatchId, take: 1 }))[0] ?? null;
  }
  if (!selectedMatch && queueMatches[0]) {
    selectedMatch = queueMatches[0];
    selectedMatchId = queueMatches[0].id;
  }

  let selectedMemberId =
    params.memberId && params.memberId.trim().length > 0 ? params.memberId.trim() : null;
  if (!selectedMemberId && selectedMatch) {
    selectedMemberId = selectedMatch.a ?? selectedMatch.b ?? null;
  }
  if (!selectedMemberId) {
    selectedMemberId = queue.members[0]?.id ?? null;
  }

  const [member, match] = await Promise.all([
    selectedMemberId ? buildMemberDossier(selectedMemberId) : Promise.resolve(null),
    selectedMatchId ? buildMatchDossier(selectedMatchId) : Promise.resolve(null),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    queue,
    selectedMemberId: member?.member.id ?? selectedMemberId ?? null,
    selectedMatchId: match?.match.matchId ?? selectedMatchId ?? null,
    member,
    match,
  };
}
