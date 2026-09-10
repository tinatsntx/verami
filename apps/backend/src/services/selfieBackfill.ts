import type { PrismaClient } from '../../prisma/generated/client';
import { normalizeSelfieKey } from './selfieStorage';

type Database = Pick<PrismaClient, 'user' | 'selfieVerificationSession'>;
type Counts = {
  scanned: number;
  safe: number;
  convertible: number;
  needsReupload: number;
  updated: number;
  changedSinceScan: number;
};

export async function backfillSelfieKeys(db: Database, apply = false) {
  const counts = (): Counts => ({
    scanned: 0,
    safe: 0,
    convertible: 0,
    needsReupload: 0,
    updated: 0,
    changedSinceScan: 0,
  });
  const users = counts();
  const sessions = counts();

  async function visit(
    row: { id: string; selfieUrl: string | null },
    ownerId: string,
    bucket: Counts,
    update: (key: string) => Promise<{ count: number }>,
  ) {
    bucket.scanned++;
    let normalized: ReturnType<typeof normalizeSelfieKey>;
    try {
      normalized = normalizeSelfieKey(row.selfieUrl ?? '', ownerId);
    } catch {
      bucket.needsReupload++;
      return;
    }
    if (!normalized.legacy) {
      bucket.safe++;
      return;
    }
    bucket.convertible++;
    if (apply) {
      const result = await update(normalized.key);
      bucket.updated += result.count;
      if (!result.count) bucket.changedSinceScan++;
    }
  }

  let cursor: string | undefined;
  for (;;) {
    const rows: Array<{ id: string; selfieUrl: string | null }> = await db.user.findMany({
      where: { selfieUrl: { not: null } },
      select: { id: true, selfieUrl: true },
      orderBy: { id: 'asc' },
      take: 200,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const row of rows) {
      await visit(row, row.id, users, (key) =>
        db.user.updateMany({
          where: { id: row.id, selfieUrl: row.selfieUrl },
          data: { selfieUrl: key },
        }),
      );
    }
    if (rows.length < 200) break;
    cursor = rows[rows.length - 1].id;
  }

  cursor = undefined;
  for (;;) {
    const rows: Array<{ id: string; userId: string; selfieUrl: string | null }> = await db.selfieVerificationSession.findMany({
      where: { selfieUrl: { not: null } },
      select: { id: true, userId: true, selfieUrl: true },
      orderBy: { id: 'asc' },
      take: 200,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const row of rows) {
      await visit(row, row.userId, sessions, (key) =>
        db.selfieVerificationSession.updateMany({
          where: { id: row.id, userId: row.userId, selfieUrl: row.selfieUrl },
          data: { selfieUrl: key },
        }),
      );
    }
    if (rows.length < 200) break;
    cursor = rows[rows.length - 1].id;
  }
  return { mode: apply ? 'apply' : 'dry-run', users, sessions };
}
