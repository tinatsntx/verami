import { describe, expect, it, vi } from 'vitest';
import { backfillSelfieKeys } from './selfieBackfill';

function database() {
  return {
    user: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'user-1', selfieUrl: 'selfies/user-1/current.jpg' },
        { id: 'user-2', selfieUrl: '/old/selfies/user-2/legacy.jpg' },
        { id: 'user-3', selfieUrl: 'selfies/someone-else/private.jpg' },
      ]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    selfieVerificationSession: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { id: 'session-1', userId: 'user-2', selfieUrl: '/old/selfies/user-2/legacy.jpg' },
        ]),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

describe('selfie key backfill', () => {
  it('defaults to a read-only dry run and reports only counts', async () => {
    const db = database();
    const result = await backfillSelfieKeys(db as any);
    expect(result.mode).toBe('dry-run');
    expect(result.users).toEqual({
      scanned: 3,
      safe: 1,
      convertible: 1,
      needsReupload: 1,
      updated: 0,
      changedSinceScan: 0,
    });
    expect(db.user.updateMany).not.toHaveBeenCalled();
    expect(db.selfieVerificationSession.updateMany).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('user-');
    expect(JSON.stringify(result)).not.toContain('.jpg');
  });

  it('only updates owned legacy keys that have not changed since the scan', async () => {
    const db = database();
    const result = await backfillSelfieKeys(db as any, true);
    expect(db.user.updateMany).toHaveBeenCalledTimes(1);
    expect(db.user.updateMany).toHaveBeenCalledWith({
      where: { id: 'user-2', selfieUrl: '/old/selfies/user-2/legacy.jpg' },
      data: { selfieUrl: 'selfies/user-2/legacy.jpg' },
    });
    expect(db.selfieVerificationSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'session-1', userId: 'user-2', selfieUrl: '/old/selfies/user-2/legacy.jpg' },
      data: { selfieUrl: 'selfies/user-2/legacy.jpg' },
    });
    expect(result.users.updated).toBe(1);
    expect(result.sessions.changedSinceScan).toBe(1);
  });

  it('continues after a full page without rescanning earlier rows', async () => {
    const db = database();
    db.user.findMany
      .mockResolvedValueOnce(
        Array.from({ length: 200 }, (_, index) => ({
          id: `user-${index}`,
          selfieUrl: `selfies/user-${index}/current.jpg`,
        })),
      )
      .mockResolvedValueOnce([]);
    await backfillSelfieKeys(db as any);
    expect(db.user.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        cursor: { id: 'user-199' },
        skip: 1,
        take: 200,
      }),
    );
  });
});
