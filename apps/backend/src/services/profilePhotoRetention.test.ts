import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { prisma } from '../db/prisma';
import * as storage from './profilePhotoStorage';
import { purgeUserSensitiveArtifacts } from './retentionOps';
import * as retention from './retentionOps';
import { processDueAccountDeletionRequests } from './accountDeletionService';

const owner = 'synthetic-owner';
const key = `profile-photos/${owner}/photo.jpg`;
beforeEach(() => {
  vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({
    selfieUrl: null,
    profile: { photos: [key, key, 'https://example.test/linked-photo.jpg'] },
  } as never);
  vi.spyOn(prisma.selfieVerificationSession, 'findMany').mockResolvedValue([]);
  vi.spyOn(prisma.faceCheckAttempt, 'findMany').mockResolvedValue([]);
  vi.spyOn(prisma.chemistryPhoto, 'findMany').mockResolvedValue([]);
  vi.spyOn(storage, 'deleteProfilePhoto').mockResolvedValue(undefined);
  vi.spyOn(prisma.profilePhotoUpload, 'findMany').mockResolvedValue([]);
});
afterEach(() => {
  vi.restoreAllMocks();
});

it('includes unique owned profile upload keys in account artifact deletion', async () => {
  const result = await purgeUserSensitiveArtifacts(owner);
  expect(storage.deleteProfilePhoto).toHaveBeenCalledTimes(1);
  expect(storage.deleteProfilePhoto).toHaveBeenCalledWith(owner, key);
  expect(result.profilePhotoKeysDeleted).toBe(1);
});

it('does not claim account artifact purge succeeded when profile storage deletion fails', async () => {
  vi.mocked(storage.deleteProfilePhoto).mockRejectedValueOnce(
    new Error('synthetic provider outage'),
  );
  await expect(purgeUserSensitiveArtifacts(owner)).rejects.toThrow('synthetic provider outage');
});

it('retains the account and blocks deletion when backing-photo cleanup fails', async () => {
  vi.spyOn(prisma.accountDeletionRequest, 'findMany').mockResolvedValue([
    { id: 'synthetic-deletion', userId: owner },
  ] as never);
  vi.spyOn(prisma.accountDeletionRequest, 'update').mockResolvedValue({
    status: 'blocked',
  } as never);
  const deleteUser = vi.fn();
  vi.spyOn(prisma, '$transaction').mockImplementation(async (callback: any) => callback({
    $queryRaw: vi.fn().mockResolvedValue([{ id: owner }]),
    accountDeletionRequest: { findUnique: vi.fn().mockResolvedValue({ userId: owner, status: 'pending' }) },
    // No matches or stakes, so the open-stake check passes and the photo purge runs.
    match: { findMany: vi.fn().mockResolvedValue([]) },
    dateStake: { findMany: vi.fn().mockResolvedValue([]) },
    stake: { findMany: vi.fn().mockResolvedValue([]) },
    stakeIntent: { findMany: vi.fn().mockResolvedValue([]) },
    user: { delete: deleteUser },
  }));
  vi.spyOn(retention, 'purgeUserSensitiveArtifacts').mockRejectedValueOnce(
    new Error('synthetic provider outage'),
  );
  expect(await processDueAccountDeletionRequests()).toBe(0);
  expect(retention.purgeUserSensitiveArtifacts).toHaveBeenCalledWith(owner, expect.anything());
  expect(deleteUser).not.toHaveBeenCalled();
  expect(prisma.accountDeletionRequest.update).toHaveBeenCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ status: 'blocked' }),
    }),
  );
});

it('purges journaled uploads even without a gallery or surviving account', async () => {
  vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
  vi.mocked(prisma.profilePhotoUpload.findMany).mockResolvedValue([{ storageKey: key }] as never);
  const result = await purgeUserSensitiveArtifacts(owner);
  expect(storage.deleteProfilePhoto).toHaveBeenCalledWith(owner, key);
  expect(result.profilePhotoKeysDeleted).toBe(1);
});
