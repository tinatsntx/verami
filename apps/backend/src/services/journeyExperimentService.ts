import type { Prisma } from '../prismaClient';

import { prisma } from '../db/prisma';
import {
  getJourneyExperimentDefinition,
  type JourneyExperimentKey,
} from '../domain/experiments/journeyExperiments';
import { resolveExperimentContext } from './experimentService';

type JsonRecord = Record<string, Prisma.InputJsonValue | null | undefined>;

export type JourneyExperimentContext = {
  key: JourneyExperimentKey;
  experimentId: string | null;
  variant: string;
  reason: string;
  active: boolean;
  assignmentUnit: 'user';
  memberVisible: boolean;
  copyFamily: string | null;
  exposureEvent: string;
};

export type MemberJourneyExperimentContext = {
  key: JourneyExperimentKey;
  variant: string;
  copyFamily: string;
};

export type MemberJourneyExperimentContexts = {
  warmIntroGuidance: MemberJourneyExperimentContext | null;
  conversationReengagement: MemberJourneyExperimentContext | null;
  proposalAssist: MemberJourneyExperimentContext | null;
};

export type JourneyExperimentActivitySummary = {
  key: JourneyExperimentKey;
  userId: string;
  variant: string;
  assignmentUnit: 'user';
  memberVisible: boolean;
  copyFamily: string | null;
  latestExposureSurface: string | null;
  latestExposureAt: string | null;
  latestOutcomeType: string | null;
  latestOutcomeAt: string | null;
};

function logJourneyExperimentEvent(event: string, payload: Record<string, unknown>) {
  console.info(JSON.stringify({ event, ...payload }));
}

function normalizeVariant(key: JourneyExperimentKey, rawVariant: string): string {
  const definition = getJourneyExperimentDefinition(key);
  if (definition.variants.includes(rawVariant)) {
    return rawVariant;
  }
  return definition.variants[0] ?? 'control';
}

function buildCopyFamily(key: JourneyExperimentKey, variant: string): string | null {
  const definition = getJourneyExperimentDefinition(key);
  return definition.copyFamilyByVariant[variant] ?? null;
}

function buildExposureSurfaceToken(
  key: JourneyExperimentKey,
  surface: string,
  dedupeKey?: string | null,
): string {
  const definition = getJourneyExperimentDefinition(key);
  return dedupeKey?.trim()
    ? `${definition.exposureEvent}:${surface}:${dedupeKey.trim()}`
    : `${definition.exposureEvent}:${surface}`;
}

function coerceMetaObject(
  meta: Prisma.InputJsonValue | null | undefined,
  eventKey: string,
): Prisma.InputJsonValue {
  if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
    return {
      ...(meta as JsonRecord),
      eventKey,
    };
  }
  if (meta === undefined || meta === null) {
    return { eventKey };
  }
  return { eventKey, value: meta };
}

function readMetaEventKey(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  return typeof candidate.eventKey === 'string' && candidate.eventKey.trim().length > 0
    ? candidate.eventKey.trim()
    : null;
}

export async function resolveJourneyExperiment(params: {
  key: JourneyExperimentKey;
  userId: string;
  requestId?: string | null;
}): Promise<JourneyExperimentContext> {
  const definition = getJourneyExperimentDefinition(params.key);
  const context = await resolveExperimentContext({
    userId: params.userId,
    key: definition.key,
    requestId: params.requestId,
  });
  const variant = normalizeVariant(definition.key, context.variant);

  return {
    key: definition.key,
    experimentId: context.experimentId,
    variant,
    reason: context.reason,
    active: Boolean(context.experimentId),
    assignmentUnit: definition.assignmentUnit,
    memberVisible: definition.memberVisible,
    copyFamily: buildCopyFamily(definition.key, variant),
    exposureEvent: definition.exposureEvent,
  };
}

function serializeMemberJourneyExperimentContext(
  context: JourneyExperimentContext,
): MemberJourneyExperimentContext | null {
  if (!context.active || !context.memberVisible || !context.copyFamily) {
    return null;
  }

  return {
    key: context.key,
    variant: context.variant,
    copyFamily: context.copyFamily,
  };
}

export async function resolveMemberJourneyExperimentContexts(
  userId: string,
  requestId?: string | null,
): Promise<MemberJourneyExperimentContexts> {
  const [warmIntroGuidance, conversationReengagement, proposalAssist] = await Promise.all([
    resolveJourneyExperiment({ key: 'warm_intro_guidance_v1', userId, requestId }),
    resolveJourneyExperiment({ key: 'conversation_reengagement_v1', userId, requestId }),
    resolveJourneyExperiment({ key: 'proposal_assist_v1', userId, requestId }),
  ]);

  return {
    warmIntroGuidance: serializeMemberJourneyExperimentContext(warmIntroGuidance),
    conversationReengagement: serializeMemberJourneyExperimentContext(conversationReengagement),
    proposalAssist: serializeMemberJourneyExperimentContext(proposalAssist),
  };
}

export async function recordJourneyExperimentExposure(params: {
  key: JourneyExperimentKey;
  userId: string;
  surface: string;
  dedupeKey?: string | null;
  requestId?: string | null;
}): Promise<JourneyExperimentContext | null> {
  const definition = getJourneyExperimentDefinition(params.key);
  if (!definition.exposureSurfaces.includes(params.surface)) {
    return null;
  }

  const context = await resolveJourneyExperiment({
    key: params.key,
    userId: params.userId,
    requestId: params.requestId,
  });
  if (!context.experimentId) {
    return context;
  }

  const surfaceToken = buildExposureSurfaceToken(params.key, params.surface, params.dedupeKey);
  const existing = await prisma.experimentExposure.findFirst({
    where: {
      experimentId: context.experimentId,
      userId: params.userId,
      variant: context.variant,
      surface: surfaceToken,
    },
    select: { id: true },
  });
  if (existing) {
    return context;
  }

  await prisma.experimentExposure.create({
    data: {
      experimentId: context.experimentId,
      userId: params.userId,
      variant: context.variant,
      surface: surfaceToken,
    },
  });

  logJourneyExperimentEvent('journey_experiment.exposure', {
    key: params.key,
    experimentId: context.experimentId,
    userId: params.userId,
    variant: context.variant,
    surface: surfaceToken,
    requestId: params.requestId,
  });

  return context;
}

export async function recordJourneyExperimentOutcome(params: {
  key: JourneyExperimentKey;
  userId: string;
  type: string;
  dedupeKey: string;
  meta?: Prisma.InputJsonValue | null;
  requestId?: string | null;
}): Promise<JourneyExperimentContext | null> {
  const definition = getJourneyExperimentDefinition(params.key);
  if (!definition.outcomeTypes.includes(params.type)) {
    return null;
  }

  const context = await resolveJourneyExperiment({
    key: params.key,
    userId: params.userId,
    requestId: params.requestId,
  });
  if (!context.experimentId) {
    return context;
  }

  const existing = await prisma.experimentOutcome.findMany({
    where: {
      experimentId: context.experimentId,
      userId: params.userId,
      variant: context.variant,
      type: params.type,
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      id: true,
      meta: true,
    },
  });
  if (existing.some((entry) => readMetaEventKey(entry.meta) === params.dedupeKey)) {
    return context;
  }

  await prisma.experimentOutcome.create({
    data: {
      experimentId: context.experimentId,
      userId: params.userId,
      variant: context.variant,
      type: params.type,
      meta: coerceMetaObject(params.meta, params.dedupeKey),
    },
  });

  logJourneyExperimentEvent('journey_experiment.outcome', {
    key: params.key,
    experimentId: context.experimentId,
    userId: params.userId,
    variant: context.variant,
    type: params.type,
    requestId: params.requestId,
  });

  return context;
}

export async function loadJourneyExperimentActivitySummaries(params: {
  userIds: string[];
  keys: JourneyExperimentKey[];
  requestId?: string | null;
}): Promise<Map<string, JourneyExperimentActivitySummary[]>> {
  const distinctUserIds = Array.from(new Set(params.userIds.filter(Boolean)));
  if (!distinctUserIds.length || !params.keys.length) {
    return new Map();
  }

  const contexts = (
    await Promise.all(
      distinctUserIds.flatMap((userId) =>
        params.keys.map((key) =>
          resolveJourneyExperiment({
            key,
            userId,
            requestId: params.requestId,
          }).then((context) => ({ userId, context })),
        ),
      ),
    )
  ).filter((entry) => entry.context.experimentId);

  if (!contexts.length) {
    return new Map();
  }

  const experimentIds = Array.from(
    new Set(
      contexts
        .map((entry) => entry.context.experimentId)
        .filter((value): value is string => Boolean(value)),
    ),
  );

  const [exposures, outcomes] = await Promise.all([
    prisma.experimentExposure.findMany({
      where: {
        experimentId: { in: experimentIds },
        userId: { in: distinctUserIds },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.experimentOutcome.findMany({
      where: {
        experimentId: { in: experimentIds },
        userId: { in: distinctUserIds },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  const summaries = new Map<string, JourneyExperimentActivitySummary[]>();
  for (const entry of contexts) {
    const context = entry.context;
    const latestExposure =
      exposures.find(
        (candidate) =>
          candidate.experimentId === context.experimentId &&
          candidate.userId === entry.userId &&
          candidate.variant === context.variant,
      ) ?? null;
    const latestOutcome =
      outcomes.find(
        (candidate) =>
          candidate.experimentId === context.experimentId &&
          candidate.userId === entry.userId &&
          candidate.variant === context.variant,
      ) ?? null;

    const current = summaries.get(entry.userId) ?? [];
    current.push({
      key: context.key,
      userId: entry.userId,
      variant: context.variant,
      assignmentUnit: context.assignmentUnit,
      memberVisible: context.memberVisible,
      copyFamily: context.copyFamily,
      latestExposureSurface: latestExposure?.surface ?? null,
      latestExposureAt: latestExposure?.createdAt.toISOString() ?? null,
      latestOutcomeType: latestOutcome?.type ?? null,
      latestOutcomeAt: latestOutcome?.createdAt.toISOString() ?? null,
    });
    summaries.set(entry.userId, current);
  }

  return summaries;
}
