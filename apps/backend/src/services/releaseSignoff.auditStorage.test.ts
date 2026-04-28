import { beforeEach, describe, expect, it, vi } from 'vitest';

const prismaMocks = vi.hoisted(() => ({
  adminAuditFindFirst: vi.fn(),
  adminAuditFindMany: vi.fn(),
}));

vi.mock('../db/prisma', () => ({
  prisma: {
    adminAudit: {
      findFirst: prismaMocks.adminAuditFindFirst,
      findMany: prismaMocks.adminAuditFindMany,
    },
  },
}));

import {
  getLatestPilotDrillSummary,
  getLatestReleaseSignoffRecord,
} from './releaseSignoff';

describe('release signoff audit storage reads', () => {
  beforeEach(() => {
    prismaMocks.adminAuditFindFirst.mockReset();
    prismaMocks.adminAuditFindMany.mockReset();
  });

  it('treats missing admin audit storage as no latest signoff record', async () => {
    prismaMocks.adminAuditFindFirst.mockRejectedValue({ code: 'P2021' });

    await expect(getLatestReleaseSignoffRecord()).resolves.toBeNull();
  });

  it('keeps pilot drill health interpretable when admin audit storage is missing', async () => {
    prismaMocks.adminAuditFindMany.mockRejectedValue({ code: 'P2021' });

    const summary = await getLatestPilotDrillSummary('2026-04-28T00:00:00.000Z');

    expect(summary).toMatchObject({
      totalRequired: 4,
      completed: 0,
      failed: 0,
      stale: [],
      items: [],
    });
    expect(summary.missing).toEqual(
      expect.arrayContaining([
        'verification_vendor_outage',
        'report_spike',
        'waitlist_only_mode',
        'worker_cron_stopped',
      ]),
    );
  });

  it('still surfaces unexpected admin audit read failures', async () => {
    prismaMocks.adminAuditFindFirst.mockRejectedValue(new Error('database unavailable'));

    await expect(getLatestReleaseSignoffRecord()).rejects.toThrow('database unavailable');
  });
});
