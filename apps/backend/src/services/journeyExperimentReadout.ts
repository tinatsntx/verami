import { experimentsEnabled } from '../config/flags';
import { prisma } from '../db/prisma';
import {
  JOURNEY_EXPERIMENT_KEYS,
  getJourneyExperimentDefinition,
  type JourneyExperimentKey,
} from '../domain/experiments/journeyExperiments';

type CountValue = number | { _all?: number; id?: number };

export type JourneyExperimentReadoutExperiment = {
  id: string;
  key: JourneyExperimentKey;
  active: boolean;
  startAt: string | null;
  endAt: string | null;
  variants: string[];
};

export type JourneyExperimentReadoutVariant = {
  variant: string;
  copyFamily: string | null;
  assignments: number;
  exposures: number;
  outcomes: Array<{
    type: string;
    count: number;
  }>;
};

export type JourneyExperimentReadoutItem = {
  key: JourneyExperimentKey;
  active: boolean;
  memberVisible: boolean;
  assignmentUnit: 'user';
  exposureEvent: string;
  exposureSurfaces: string[];
  outcomeTypes: string[];
  experiment: JourneyExperimentReadoutExperiment | null;
  variants: JourneyExperimentReadoutVariant[];
  latestExposure: {
    variant: string;
    surface: string;
    createdAt: string;
  } | null;
  latestOutcome: {
    variant: string;
    type: string;
    createdAt: string;
  } | null;
  totals: {
    assignments: number;
    exposures: number;
    outcomes: number;
  };
};

export type JourneyExperimentReadout = {
  generatedAt: string;
  featureEnabled: boolean;
  totals: {
    experiments: number;
    active: number;
    assignments: number;
    exposures: number;
    outcomes: number;
  };
  items: JourneyExperimentReadoutItem[];
};

export type JourneyExperimentReadoutExperimentRecord = {
  id: string;
  key: string;
  active: boolean;
  startAt: Date | string | null;
  endAt: Date | string | null;
};

export type JourneyExperimentReadoutCountRow = {
  experimentId: string;
  variant: string | null;
  type?: string | null;
  _count: CountValue;
};

export type JourneyExperimentReadoutExposureRow = {
  experimentId: string;
  variant: string | null;
  surface: string | null;
  createdAt: Date | string | null;
};

export type JourneyExperimentReadoutOutcomeRow = {
  experimentId: string;
  variant: string | null;
  type: string | null;
  createdAt: Date | string | null;
};

export type BuildJourneyExperimentReadoutParams = {
  now?: Date;
  featureEnabled?: boolean;
  experiments: JourneyExperimentReadoutExperimentRecord[];
  assignments: JourneyExperimentReadoutCountRow[];
  exposures: JourneyExperimentReadoutCountRow[];
  outcomes: JourneyExperimentReadoutCountRow[];
  latestExposures: JourneyExperimentReadoutExposureRow[];
  latestOutcomes: JourneyExperimentReadoutOutcomeRow[];
};

function countFromRow(value: CountValue): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
  const count = value._all ?? value.id ?? 0;
  return Number.isFinite(count) && count > 0 ? count : 0;
}

function toIsoString(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function isExperimentRecordActive(
  record: JourneyExperimentReadoutExperimentRecord | null,
  now: Date,
): boolean {
  if (!record?.active) {
    return false;
  }
  const startAt = record.startAt ? new Date(record.startAt).getTime() : null;
  const endAt = record.endAt ? new Date(record.endAt).getTime() : null;
  const nowMs = now.getTime();
  if (startAt !== null && !Number.isNaN(startAt) && startAt > nowMs) {
    return false;
  }
  if (endAt !== null && !Number.isNaN(endAt) && endAt < nowMs) {
    return false;
  }
  return true;
}

function countKey(experimentId: string, variant: string, type?: string): string {
  return type ? `${experimentId}:${variant}:${type}` : `${experimentId}:${variant}`;
}

function buildCountMap(rows: JourneyExperimentReadoutCountRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.experimentId || !row.variant) {
      continue;
    }
    const key = countKey(row.experimentId, row.variant, row.type ?? undefined);
    counts.set(key, (counts.get(key) ?? 0) + countFromRow(row._count));
  }
  return counts;
}

function sanitizeExposureSurface(key: JourneyExperimentKey, surface: string | null): string | null {
  if (!surface) {
    return null;
  }
  const definition = getJourneyExperimentDefinition(key);
  const prefix = `${definition.exposureEvent}:`;
  const withoutEvent = surface.startsWith(prefix) ? surface.slice(prefix.length) : surface;
  const baseSurface = withoutEvent.split(':')[0] ?? withoutEvent;
  return definition.exposureSurfaces.includes(baseSurface) ? baseSurface : 'other';
}

function latestExposureFor(
  key: JourneyExperimentKey,
  experimentId: string,
  variants: readonly string[],
  rows: JourneyExperimentReadoutExposureRow[],
): JourneyExperimentReadoutItem['latestExposure'] {
  for (const row of rows) {
    if (row.experimentId !== experimentId || !row.variant || !variants.includes(row.variant)) {
      continue;
    }
    const createdAt = toIsoString(row.createdAt);
    const surface = sanitizeExposureSurface(key, row.surface);
    if (!createdAt || !surface) {
      continue;
    }
    return {
      variant: row.variant,
      surface,
      createdAt,
    };
  }
  return null;
}

function latestOutcomeFor(
  experimentId: string,
  variants: readonly string[],
  outcomeTypes: readonly string[],
  rows: JourneyExperimentReadoutOutcomeRow[],
): JourneyExperimentReadoutItem['latestOutcome'] {
  for (const row of rows) {
    if (
      row.experimentId !== experimentId ||
      !row.variant ||
      !row.type ||
      !variants.includes(row.variant) ||
      !outcomeTypes.includes(row.type)
    ) {
      continue;
    }
    const createdAt = toIsoString(row.createdAt);
    if (!createdAt) {
      continue;
    }
    return {
      variant: row.variant,
      type: row.type,
      createdAt,
    };
  }
  return null;
}

export function summarizeJourneyExperimentReadout(
  params: BuildJourneyExperimentReadoutParams,
): JourneyExperimentReadout {
  const now = params.now ?? new Date();
  const featureEnabled = params.featureEnabled ?? true;
  const experimentsByKey = new Map<
    JourneyExperimentKey,
    JourneyExperimentReadoutExperimentRecord
  >();
  for (const experiment of params.experiments) {
    if (JOURNEY_EXPERIMENT_KEYS.includes(experiment.key as JourneyExperimentKey)) {
      experimentsByKey.set(experiment.key as JourneyExperimentKey, experiment);
    }
  }

  const assignmentCounts = buildCountMap(params.assignments);
  const exposureCounts = buildCountMap(params.exposures);
  const outcomeCounts = buildCountMap(params.outcomes);

  const items = JOURNEY_EXPERIMENT_KEYS.map((key): JourneyExperimentReadoutItem => {
    const definition = getJourneyExperimentDefinition(key);
    const experimentRecord = experimentsByKey.get(key) ?? null;
    const experimentActive = featureEnabled && isExperimentRecordActive(experimentRecord, now);
    const experiment = experimentRecord
      ? {
          id: experimentRecord.id,
          key,
          active: experimentRecord.active,
          startAt: toIsoString(experimentRecord.startAt),
          endAt: toIsoString(experimentRecord.endAt),
          variants: [...definition.variants],
        }
      : null;

    const variants = definition.variants.map((variant): JourneyExperimentReadoutVariant => {
      const assignments = experimentRecord
        ? (assignmentCounts.get(countKey(experimentRecord.id, variant)) ?? 0)
        : 0;
      const exposures = experimentRecord
        ? (exposureCounts.get(countKey(experimentRecord.id, variant)) ?? 0)
        : 0;
      const outcomes = definition.outcomeTypes.map((type) => ({
        type,
        count: experimentRecord
          ? (outcomeCounts.get(countKey(experimentRecord.id, variant, type)) ?? 0)
          : 0,
      }));

      return {
        variant,
        copyFamily: definition.copyFamilyByVariant[variant] ?? null,
        assignments,
        exposures,
        outcomes,
      };
    });

    const totals = variants.reduce(
      (sum, variant) => ({
        assignments: sum.assignments + variant.assignments,
        exposures: sum.exposures + variant.exposures,
        outcomes:
          sum.outcomes + variant.outcomes.reduce((count, outcome) => count + outcome.count, 0),
      }),
      { assignments: 0, exposures: 0, outcomes: 0 },
    );

    return {
      key,
      active: experimentActive,
      memberVisible: definition.memberVisible,
      assignmentUnit: definition.assignmentUnit,
      exposureEvent: definition.exposureEvent,
      exposureSurfaces: [...definition.exposureSurfaces],
      outcomeTypes: [...definition.outcomeTypes],
      experiment,
      variants,
      latestExposure: experimentRecord
        ? latestExposureFor(key, experimentRecord.id, definition.variants, params.latestExposures)
        : null,
      latestOutcome: experimentRecord
        ? latestOutcomeFor(
            experimentRecord.id,
            definition.variants,
            definition.outcomeTypes,
            params.latestOutcomes,
          )
        : null,
      totals,
    };
  });

  return {
    generatedAt: now.toISOString(),
    featureEnabled,
    totals: {
      experiments: items.length,
      active: items.filter((item) => item.active).length,
      assignments: items.reduce((sum, item) => sum + item.totals.assignments, 0),
      exposures: items.reduce((sum, item) => sum + item.totals.exposures, 0),
      outcomes: items.reduce((sum, item) => sum + item.totals.outcomes, 0),
    },
    items,
  };
}

async function safelyRead<T>(label: string, read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read();
  } catch (error) {
    console.warn('journey_experiment_readout_query_failed', { label, error });
    return fallback;
  }
}

export async function buildJourneyExperimentReadout(): Promise<JourneyExperimentReadout> {
  const featureEnabled = experimentsEnabled();
  const experiments = await safelyRead(
    'experiments',
    () =>
      prisma.experiment.findMany({
        where: { key: { in: [...JOURNEY_EXPERIMENT_KEYS] } },
        select: {
          id: true,
          key: true,
          active: true,
          startAt: true,
          endAt: true,
        },
      }),
    [],
  );
  const experimentIds = experiments.map((experiment) => experiment.id);

  if (!experimentIds.length) {
    return summarizeJourneyExperimentReadout({
      featureEnabled,
      experiments,
      assignments: [],
      exposures: [],
      outcomes: [],
      latestExposures: [],
      latestOutcomes: [],
    });
  }

  const [assignments, exposures, outcomes, latestExposures, latestOutcomes] = await Promise.all([
    safelyRead(
      'assignments',
      () =>
        prisma.experimentAssignment.groupBy({
          by: ['experimentId', 'variant'],
          where: { experimentId: { in: experimentIds } },
          _count: { _all: true },
        }),
      [],
    ),
    safelyRead(
      'exposures',
      () =>
        prisma.experimentExposure.groupBy({
          by: ['experimentId', 'variant'],
          where: { experimentId: { in: experimentIds } },
          _count: { _all: true },
        }),
      [],
    ),
    safelyRead(
      'outcomes',
      () =>
        prisma.experimentOutcome.groupBy({
          by: ['experimentId', 'variant', 'type'],
          where: { experimentId: { in: experimentIds } },
          _count: { _all: true },
        }),
      [],
    ),
    safelyRead(
      'latest_exposures',
      () =>
        prisma.experimentExposure.findMany({
          where: { experimentId: { in: experimentIds } },
          orderBy: { createdAt: 'desc' },
          take: 200,
          select: {
            experimentId: true,
            variant: true,
            surface: true,
            createdAt: true,
          },
        }),
      [],
    ),
    safelyRead(
      'latest_outcomes',
      () =>
        prisma.experimentOutcome.findMany({
          where: { experimentId: { in: experimentIds } },
          orderBy: { createdAt: 'desc' },
          take: 200,
          select: {
            experimentId: true,
            variant: true,
            type: true,
            createdAt: true,
          },
        }),
      [],
    ),
  ]);

  return summarizeJourneyExperimentReadout({
    featureEnabled,
    experiments,
    assignments,
    exposures,
    outcomes,
    latestExposures,
    latestOutcomes,
  });
}
