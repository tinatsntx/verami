import { Prisma } from "../prismaClient";

import { prisma } from "../db/prisma";
import { deleteSelfie } from "./selfieStorage";
import { deleteTrustMedia } from "./trustMediaStorage";
import { deleteProfilePhoto, normalizeProfilePhotoStorageKey } from "./profilePhotoStorage";

type RetentionSummary = {
  chemistryPhotosDeleted: number;
  faceCheckAttemptsPurged: number;
  selfieSessionsPurged: number;
  exportsExpired: number;
  retainedCurrentSelfies: number;
};

type DueCounts = {
  chemistryPhotosDue: number;
  faceCheckMediaDue: number;
  selfieSessionsDue: number;
  exportsDue: number;
  pendingDeletionRequests: number;
  blockedDeletionRequests: number;
  readyExports: number;
};

type SensitiveArtifactPlan = {
  selfieKeys: string[];
  faceCheckKeys: string[];
  chemistryKeys: string[];
  profilePhotoKeys: string[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function parseFaceCheckSelfieKeys(value: unknown): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [];
  }
  return Object.values(value)
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => entry.trim());
}

function faceCheckRetentionCutoff(now = new Date()) {
  return new Date(now.getTime() - parsePositiveInt(process.env.FACE_CHECK_RETENTION_HOURS, 24) * 60 * 60 * 1000);
}

function selfieSessionRetentionCutoff(now = new Date()) {
  return new Date(now.getTime() - parsePositiveInt(process.env.SELFIE_SESSION_RETENTION_HOURS, 24) * 60 * 60 * 1000);
}

function serializeJobError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function createJobRun(input: {
  kind: "PURGE_DUE_ARTIFACTS" | "ACCOUNT_DELETION_PROCESSING";
  dryRun?: boolean;
  createdBy?: string | null;
}) {
  return prisma.retentionJobRun.create({
    data: {
      kind: input.kind,
      status: "RUNNING",
      dryRun: input.dryRun ?? false,
      createdBy: input.createdBy ?? null,
    },
    select: {
      id: true,
    },
  });
}

export async function finishRetentionJobRun(input: {
  jobRunId: string;
  status: "SUCCEEDED" | "FAILED";
  summary?: unknown;
  error?: string | null;
}) {
  await prisma.retentionJobRun.update({
    where: { id: input.jobRunId },
    data: {
      status: input.status,
      completedAt: new Date(),
      summary: input.summary == null ? undefined : (input.summary as Prisma.InputJsonValue),
      error: input.error ?? null,
    },
  });
}

async function collectDueCounts(now = new Date()): Promise<DueCounts> {
  const faceCutoff = faceCheckRetentionCutoff(now);
  const selfieCutoff = selfieSessionRetentionCutoff(now);

  const [chemistryPhotosDue, faceCandidates, selfieCandidates, exportsDue, pendingDeletionRequests, blockedDeletionRequests, readyExports] =
    await Promise.all([
      prisma.chemistryPhoto.count({
        where: {
          deleteAt: { lte: now },
        },
      }),
      prisma.faceCheckAttempt.findMany({
        where: {
          mediaDeletedAt: null,
          createdAt: { lte: faceCutoff },
        },
        select: { id: true, selfieKeys: true },
      }),
      prisma.selfieVerificationSession.findMany({
        where: {
          mediaDeletedAt: null,
          selfieUrl: { not: null },
          completedAt: { lte: selfieCutoff },
        },
        select: {
          id: true,
          selfieUrl: true,
          user: {
            select: {
              selfieUrl: true,
            },
          },
        },
      }),
      prisma.accountDataExportJob.count({
        where: {
          expiresAt: { lte: now },
          status: { not: "expired" },
        },
      }),
      prisma.accountDeletionRequest.count({
        where: {
          status: { in: ["pending", "in_progress"] },
        },
      }),
      prisma.accountDeletionRequest.count({
        where: {
          status: "blocked",
        },
      }),
      prisma.accountDataExportJob.count({
        where: {
          status: "ready",
          expiresAt: { gt: now },
        },
      }),
    ]);

  const faceCheckMediaDue = faceCandidates.filter((candidate) => parseFaceCheckSelfieKeys(candidate.selfieKeys).length > 0).length;
  const selfieSessionsDue = selfieCandidates.filter((candidate) => {
    const sessionSelfie = candidate.selfieUrl?.trim();
    const userSelfie = candidate.user.selfieUrl?.trim();
    return Boolean(sessionSelfie && (!userSelfie || sessionSelfie !== userSelfie));
  }).length;

  return {
    chemistryPhotosDue,
    faceCheckMediaDue,
    selfieSessionsDue,
    exportsDue,
    pendingDeletionRequests,
    blockedDeletionRequests,
    readyExports,
  };
}

export async function buildSensitiveArtifactPlan(userId: string, db: Prisma.TransactionClient = prisma): Promise<SensitiveArtifactPlan> {
  const [user, selfieSessions, faceAttempts, chemistryPhotos, pendingUploads] = await Promise.all([
    db.user.findUnique({
      where: { id: userId },
      select: { selfieUrl: true, profile: { select: { photos: true } } },
    }),
    db.selfieVerificationSession.findMany({
      where: { userId, selfieUrl: { not: null } },
      select: { selfieUrl: true },
    }),
    db.faceCheckAttempt.findMany({
      where: { userId },
      select: { selfieKeys: true },
    }),
    db.chemistryPhoto.findMany({
      where: { userId },
      select: { storageKey: true },
    }),
    db.profilePhotoUpload.findMany({ where: { userId }, select: { storageKey: true } }),
  ]);

  const selfieKeySet = new Set<string>();
  if (user?.selfieUrl?.trim()) {
    selfieKeySet.add(user.selfieUrl.trim());
  }
  selfieSessions.forEach((session) => {
    if (session.selfieUrl?.trim()) {
      selfieKeySet.add(session.selfieUrl.trim());
    }
  });

  const faceKeySet = new Set<string>();
  faceAttempts.forEach((attempt) => {
    parseFaceCheckSelfieKeys(attempt.selfieKeys).forEach((key) => faceKeySet.add(key));
  });

  return {
    selfieKeys: Array.from(selfieKeySet),
    faceCheckKeys: Array.from(faceKeySet),
    chemistryKeys: chemistryPhotos.map((photo) => photo.storageKey),
    profilePhotoKeys: Array.isArray(user?.profile?.photos)
      ? Array.from(new Set([...pendingUploads.map((upload) => upload.storageKey), ...user.profile.photos.filter((key): key is string => typeof key === 'string')
          .map(normalizeProfilePhotoStorageKey).filter((key): key is string => key !== null)]))
      : pendingUploads.map((upload) => upload.storageKey),
  };
}

export async function purgeUserSensitiveArtifacts(userId: string, db: Prisma.TransactionClient = prisma): Promise<{
  selfieKeysDeleted: number;
  faceCheckKeysDeleted: number;
  chemistryKeysDeleted: number;
  profilePhotoKeysDeleted: number;
}> {
  const plan = await buildSensitiveArtifactPlan(userId, db);

  await Promise.all(plan.selfieKeys.map((key) => deleteSelfie(key).catch(() => undefined)));
  await Promise.all(plan.faceCheckKeys.map((key) => deleteTrustMedia("facecheck", key).catch(() => undefined)));
  await Promise.all(plan.chemistryKeys.map((key) => deleteTrustMedia("chemistry", key).catch(() => undefined)));
  await Promise.all(plan.profilePhotoKeys.map((key) => deleteProfilePhoto(userId, key)));

  return {
    selfieKeysDeleted: plan.selfieKeys.length,
    faceCheckKeysDeleted: plan.faceCheckKeys.length,
    chemistryKeysDeleted: plan.chemistryKeys.length,
    profilePhotoKeysDeleted: plan.profilePhotoKeys.length,
  };
}

async function expireDueExports(now = new Date(), dryRun = false): Promise<number> {
  const due = await prisma.accountDataExportJob.findMany({
    where: {
      expiresAt: { lte: now },
      status: { not: "expired" },
    },
    select: {
      id: true,
    },
    take: 500,
  });

  if (!dryRun) {
    for (const job of due) {
      await prisma.accountDataExportJob.update({
        where: { id: job.id },
        data: {
          status: "expired",
          payload: {
            expired: true,
            omitted: ["payload_pruned_after_expiry"],
          } as Prisma.InputJsonValue,
        },
      });
    }
  }

  return due.length;
}

async function purgeFaceCheckMedia(now = new Date(), dryRun = false): Promise<number> {
  const attempts = await prisma.faceCheckAttempt.findMany({
    where: {
      mediaDeletedAt: null,
      createdAt: { lte: faceCheckRetentionCutoff(now) },
    },
    select: {
      id: true,
      selfieKeys: true,
    },
    take: 500,
  });

  let processed = 0;
  for (const attempt of attempts) {
    const keys = parseFaceCheckSelfieKeys(attempt.selfieKeys);
    if (!keys.length) {
      continue;
    }
    if (!dryRun) {
      const deletionResults = await Promise.allSettled(
        keys.map((key) => deleteTrustMedia("facecheck", key)),
      );
      if (deletionResults.some((result) => result.status === "rejected")) {
        continue;
      }
      await prisma.faceCheckAttempt.update({
        where: { id: attempt.id },
        data: {
          selfieKeys: Prisma.JsonNull,
          mediaDeletedAt: now,
        },
      });
    }
    processed += 1;
  }

  return processed;
}

async function purgeSelfieSessions(now = new Date(), dryRun = false): Promise<{
  purged: number;
  retainedCurrent: number;
}> {
  const sessions = await prisma.selfieVerificationSession.findMany({
    where: {
      mediaDeletedAt: null,
      selfieUrl: { not: null },
      completedAt: { lte: selfieSessionRetentionCutoff(now) },
    },
    select: {
      id: true,
      selfieUrl: true,
      user: {
        select: {
          selfieUrl: true,
        },
      },
    },
    take: 500,
  });

  let purged = 0;
  let retainedCurrent = 0;
  for (const session of sessions) {
    const sessionSelfie = session.selfieUrl?.trim();
    const currentSelfie = session.user.selfieUrl?.trim();
    if (!sessionSelfie) {
      continue;
    }
    if (currentSelfie && currentSelfie === sessionSelfie) {
      retainedCurrent += 1;
      continue;
    }
    if (!dryRun) {
      await deleteSelfie(sessionSelfie).catch(() => undefined);
      await prisma.selfieVerificationSession.update({
        where: { id: session.id },
        data: {
          selfieUrl: null,
          mediaDeletedAt: now,
        },
      });
    }
    purged += 1;
  }

  return { purged, retainedCurrent };
}

async function purgeChemistryPhotos(now = new Date(), dryRun = false): Promise<number> {
  const due = await prisma.chemistryPhoto.findMany({
    where: {
      deleteAt: { lte: now },
    },
    select: {
      id: true,
      storageKey: true,
    },
    take: 500,
  });

  if (!dryRun && due.length > 0) {
    const uniqueKeys = Array.from(new Set(due.map((p) => p.storageKey)));
    await Promise.all(uniqueKeys.map((key) => deleteTrustMedia("chemistry", key).catch(() => undefined)));

    const ids = due.map((p) => p.id);
    await prisma.chemistryPhoto.deleteMany({
      where: { id: { in: ids } },
    });
  }

  return due.length;
}

export async function purgeDueSensitiveArtifacts(input?: { dryRun?: boolean; createdBy?: string | null }) {
  const dryRun = input?.dryRun ?? false;
  const now = new Date();
  const job = await createJobRun({
    kind: "PURGE_DUE_ARTIFACTS",
    dryRun,
    createdBy: input?.createdBy ?? "system",
  });

  try {
    const chemistryPhotosDeleted = await purgeChemistryPhotos(now, dryRun);
    const faceCheckAttemptsPurged = await purgeFaceCheckMedia(now, dryRun);
    const selfieSessionResult = await purgeSelfieSessions(now, dryRun);
    const exportsExpired = await expireDueExports(now, dryRun);

    const summary: RetentionSummary = {
      chemistryPhotosDeleted,
      faceCheckAttemptsPurged,
      selfieSessionsPurged: selfieSessionResult.purged,
      exportsExpired,
      retainedCurrentSelfies: selfieSessionResult.retainedCurrent,
    };

    await finishRetentionJobRun({
      jobRunId: job.id,
      status: "SUCCEEDED",
      summary,
    });

    return summary;
  } catch (error) {
    await finishRetentionJobRun({
      jobRunId: job.id,
      status: "FAILED",
      error: serializeJobError(error),
    });
    throw error;
  }
}

export async function getRetentionHealthSnapshot(now = new Date()) {
  const dueCounts = await collectDueCounts(now);
  const [latestPurgeJob, latestDeletionJob, oldestPendingDeletion, oldestReadyExport] = await Promise.all([
    prisma.retentionJobRun.findFirst({
      where: { kind: "PURGE_DUE_ARTIFACTS" },
      orderBy: { startedAt: "desc" },
    }),
    prisma.retentionJobRun.findFirst({
      where: { kind: "ACCOUNT_DELETION_PROCESSING" },
      orderBy: { startedAt: "desc" },
    }),
    prisma.accountDeletionRequest.findFirst({
      where: { status: { in: ["pending", "in_progress", "blocked"] } },
      orderBy: { requestedAt: "asc" },
      select: { requestedAt: true, status: true },
    }),
    prisma.accountDataExportJob.findFirst({
      where: { status: "ready", expiresAt: { gt: now } },
      orderBy: { requestedAt: "asc" },
      select: { requestedAt: true, expiresAt: true },
    }),
  ]);

  return {
    dueCounts,
    latestJobs: {
      purge: latestPurgeJob
        ? {
            status: latestPurgeJob.status,
            dryRun: latestPurgeJob.dryRun,
            startedAt: latestPurgeJob.startedAt.toISOString(),
            completedAt: latestPurgeJob.completedAt?.toISOString() ?? null,
            summary: latestPurgeJob.summary ?? null,
            error: latestPurgeJob.error ?? null,
          }
        : null,
      accountDeletion: latestDeletionJob
        ? {
            status: latestDeletionJob.status,
            dryRun: latestDeletionJob.dryRun,
            startedAt: latestDeletionJob.startedAt.toISOString(),
            completedAt: latestDeletionJob.completedAt?.toISOString() ?? null,
            summary: latestDeletionJob.summary ?? null,
            error: latestDeletionJob.error ?? null,
          }
        : null,
    },
    backlog: {
      oldestPendingDeletionAgeHours: oldestPendingDeletion
        ? Number(((now.getTime() - oldestPendingDeletion.requestedAt.getTime()) / (60 * 60 * 1000)).toFixed(2))
        : 0,
      oldestReadyExportAgeHours: oldestReadyExport
        ? Number(((now.getTime() - oldestReadyExport.requestedAt.getTime()) / (60 * 60 * 1000)).toFixed(2))
        : 0,
    },
    thresholds: {
      purgeBacklogWarningCount: parsePositiveInt(process.env.PURGE_BACKLOG_WARNING_COUNT, 25),
      exportReadyWarningHours: parsePositiveInt(process.env.EXPORT_READY_WARNING_HOURS, 72),
    },
  };
}

export const retentionDefaultsForDocs = {
  chemistryPhotoRetentionDays: parsePositiveInt(process.env.CHEMISTRY_RAW_RETENTION_DAYS, 1),
  faceCheckRetentionHours: parsePositiveInt(process.env.FACE_CHECK_RETENTION_HOURS, 24),
  selfieSessionRetentionHours: parsePositiveInt(process.env.SELFIE_SESSION_RETENTION_HOURS, 24),
  exportRetentionDays: parsePositiveInt(process.env.ACCOUNT_DELETION_EXPORT_TTL_DAYS, 7),
  accountDeletionGraceDays: parsePositiveInt(process.env.ACCOUNT_DELETION_GRACE_DAYS, 30),
  reportAuditRetentionDays: parsePositiveInt(process.env.REPORT_AUDIT_RETENTION_DAYS, 365),
  accountDeletionAuditRetentionDays: parsePositiveInt(process.env.ACCOUNT_DELETION_AUDIT_RETENTION_DAYS, 365),
  launchAuditRetentionDays: parsePositiveInt(process.env.LAUNCH_AUDIT_RETENTION_DAYS, 365),
  defaultWaitlistRetentionDays: parsePositiveInt(process.env.WAITLIST_RETENTION_DAYS, 365),
  defaultMetricsRetentionDays: parsePositiveInt(process.env.METRICS_RETENTION_DAYS, 365),
  horizonDays: Math.round(DAY_MS / DAY_MS),
};
