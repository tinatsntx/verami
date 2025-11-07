import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { featureFlags } from "../featureFlags/sdk";
import { incognitoRevealCounter, incognitoToggleCounter } from "../analytics/metrics";
import { publishEvent } from "../events/eventBus";
import { invalidateFeedCacheForUser } from "./cacheService";
import { env } from "../config/env";
import { isPairBlocked } from "./blockService";
import { ensureUserAllowed } from "./riskService";

const userVisibilityInclude = {
  likesReceived: {
    select: {
      fromUserId: true,
      toUserId: true,
      curated: true
    }
  },
  likesSent: {
    select: {
      fromUserId: true,
      toUserId: true,
      curated: true
    }
  }
} satisfies Prisma.UserInclude;

type UserWithVisibility = Prisma.UserGetPayload<{ include: typeof userVisibilityInclude }>;

type VisibilityReason = "public" | "liked_by_viewer" | "liked_you" | "curated" | "flag_off";

export type ProfileView = {
  id: string;
  displayName: string | null;
  incognito: boolean;
  visibility: VisibilityReason;
  likedByViewer: boolean;
  likedViewer: boolean;
};

export type LikeResult = {
  fromUserId: string;
  toUserId: string;
  curated: boolean;
  createdAt: Date;
};

const defaultOrderBy: Prisma.UserOrderByWithRelationInput = { createdAt: "desc" };

function buildVisibilityWhere(viewerId: string): Prisma.UserWhereInput[] {
  return [
    { incognito: false },
    { likesReceived: { some: { fromUserId: viewerId } } },
    { likesSent: { some: { toUserId: viewerId } } },
    { likesReceived: { some: { curated: true, fromUserId: viewerId } } }
  ];
}

function blockGuard(viewerId: string): Prisma.UserWhereInput {
  return {
    blocksReceived: { none: { blockerId: viewerId } },
    blocksInitiated: { none: { blockedId: viewerId } }
  };
}

function riskGuard(): Prisma.UserWhereInput {
  return {
    OR: [{ riskScore: null }, { riskScore: { score: { lt: env.RISK_SCORE_RESTRICT_THRESHOLD } } }]
  };
}

function resolveVisibility(
  user: UserWithVisibility,
  viewerId: string,
  incognitoEnabled: boolean
): { visible: boolean; reason: VisibilityReason } {
  if (user.id === viewerId) {
    return { visible: false, reason: "public" };
  }

  if (!incognitoEnabled) {
    return { visible: true, reason: user.incognito ? "flag_off" : "public" };
  }

  if (!user.incognito) {
    return { visible: true, reason: "public" };
  }

  const likedByViewer = user.likesReceived.some((like) => like.fromUserId === viewerId);
  if (likedByViewer) {
    return { visible: true, reason: "liked_by_viewer" };
  }

  const likedViewer = user.likesSent.some((like) => like.toUserId === viewerId);
  if (likedViewer) {
    return { visible: true, reason: "liked_you" };
  }

  const curatedForViewer = user.likesReceived.some((like) => like.curated && like.fromUserId === viewerId);
  if (curatedForViewer) {
    return { visible: true, reason: "curated" };
  }

  return { visible: false, reason: "public" };
}

function toProfileView(user: UserWithVisibility, viewerId: string, reason: VisibilityReason): ProfileView {
  const likedByViewer = user.likesReceived.some((like) => like.fromUserId === viewerId);
  const likedViewer = user.likesSent.some((like) => like.toUserId === viewerId);
  return {
    id: user.id,
    displayName: user.displayName ?? null,
    incognito: user.incognito,
    visibility: reason,
    likedByViewer,
    likedViewer
  };
}

function applySearchFilter(query?: string): Prisma.UserWhereInput | undefined {
  if (!query?.trim()) return undefined;
  const term = query.trim();
  return {
    OR: [
      { displayName: { contains: term, mode: "insensitive" } },
      { email: { contains: term, mode: "insensitive" } }
    ]
  };
}

export async function listFeedProfiles(
  viewerId: string,
  opts: { limit?: number } = {}
): Promise<ProfileView[]> {
  const incognitoEnabled = await featureFlags.isEnabled("incognito_mode_v1");

  const where: Prisma.UserWhereInput = {
    id: { not: viewerId },
    OR: buildVisibilityWhere(viewerId),
    AND: [blockGuard(viewerId), riskGuard()]
  };

  const records = await prisma.user.findMany({
    where,
    include: userVisibilityInclude,
    orderBy: defaultOrderBy,
    take: opts.limit ?? 50
  });

  return filterVisibleProfiles(records, viewerId, incognitoEnabled);
}

export async function searchProfiles(
  viewerId: string,
  query: string,
  opts: { limit?: number } = {}
): Promise<ProfileView[]> {
  const incognitoEnabled = await featureFlags.isEnabled("incognito_mode_v1");
  const searchWhere = applySearchFilter(query);

  const where: Prisma.UserWhereInput = {
    id: { not: viewerId },
    OR: buildVisibilityWhere(viewerId),
    AND: [blockGuard(viewerId), riskGuard(), ...(searchWhere ? [searchWhere] : [])]
  };

  const records = await prisma.user.findMany({
    where,
    include: userVisibilityInclude,
    orderBy: defaultOrderBy,
    take: opts.limit ?? 50
  });

  return filterVisibleProfiles(records, viewerId, incognitoEnabled);
}

export async function listMutualProfiles(viewerId: string): Promise<ProfileView[]> {
  const incognitoEnabled = await featureFlags.isEnabled("incognito_mode_v1");

  const where: Prisma.UserWhereInput = {
    id: { not: viewerId },
    likesReceived: { some: { fromUserId: viewerId } },
    likesSent: { some: { toUserId: viewerId } },
    OR: buildVisibilityWhere(viewerId),
    AND: [blockGuard(viewerId), riskGuard()]
  };

  const records = await prisma.user.findMany({
    where,
    include: userVisibilityInclude,
    orderBy: defaultOrderBy
  });

  return filterVisibleProfiles(records, viewerId, incognitoEnabled).filter(
    (profile) => profile.likedByViewer && profile.likedViewer
  );
}

function filterVisibleProfiles(
  records: UserWithVisibility[],
  viewerId: string,
  incognitoEnabled: boolean
): ProfileView[] {
  const results: ProfileView[] = [];

  for (const record of records) {
    const { visible, reason } = resolveVisibility(record, viewerId, incognitoEnabled);
    if (!visible) continue;
    if (record.incognito && incognitoEnabled && reason !== "public" && reason !== "flag_off") {
      incognitoRevealCounter.add(1, { reason });
    }
    results.push(toProfileView(record, viewerId, reason));
  }

  return results;
}

export async function getIncognitoStatus(userId: string): Promise<{ incognito: boolean }> {
  const result = await prisma.user.findUnique({
    where: { id: userId },
    select: { incognito: true }
  });
  return { incognito: result?.incognito ?? false };
}

export async function setIncognito(userId: string, enabled: boolean): Promise<{ incognito: boolean }> {
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { incognito: enabled },
    select: { incognito: true }
  });

  incognitoToggleCounter.add(1, { enabled: enabled ? "true" : "false" });
  publishEvent("incognito.toggled", { userId, enabled });
  await invalidateFeedCacheForUser(userId);

  return { incognito: updated.incognito };
}

export async function sendLike(
  fromUserId: string,
  toUserId: string,
  options: { curated?: boolean } = {}
): Promise<LikeResult> {
  await ensureUserAllowed(fromUserId);
  if (await isPairBlocked(fromUserId, toUserId)) {
    throw new Error("Unable to interact with a blocked profile");
  }
  const curated = Boolean(options.curated);
  const record = await prisma.userLike.upsert({
    where: {
      fromUserId_toUserId: {
        fromUserId,
        toUserId
      }
    },
    update: {
      curated
    },
    create: {
      fromUserId,
      toUserId,
      curated
    }
  });

  await invalidateFeedCacheForUser(fromUserId);
  await invalidateFeedCacheForUser(toUserId);

  publishEvent("like.sent", { fromUserId, toUserId, curated });

  return {
    fromUserId: record.fromUserId,
    toUserId: record.toUserId,
    curated: record.curated,
    createdAt: record.createdAt
  };
}
