import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DeleteObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let scratch: string;
const send = vi.fn();
const sign = vi.fn();
const owner = 'synthetic-owner';
const file = {
  originalname: 'photo.jpg',
  mimetype: 'image/jpeg',
  buffer: Buffer.from('synthetic-image-bytes'),
  size: 21,
} as Express.Multer.File;

async function storage(provider = 'local', bucket: string | null = 'synthetic-bucket') {
  vi.resetModules();
  const env = { SELFIE_STORAGE_PROVIDER: provider, SELFIE_S3_BUCKET: bucket ?? undefined } as Record<
    string,
    string | undefined
  >;
  vi.doMock('../shared/env.js', () => ({ getOptionalEnv: (key: string) => env[key] }));
  vi.doMock('@aws-sdk/client-s3', async () => ({
    ...(await vi.importActual<typeof import('@aws-sdk/client-s3')>('@aws-sdk/client-s3')),
    S3Client: class {
      send = send;
    },
  }));
  vi.doMock('@aws-sdk/s3-request-presigner', () => ({ getSignedUrl: sign }));
  const cwd = vi.spyOn(process, 'cwd').mockReturnValue(scratch);
  try {
    return await import('./profilePhotoStorage.js');
  } finally {
    cwd.mockRestore();
  }
}

beforeEach(async () => {
  scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'verami-photo-test-'));
  send.mockReset().mockResolvedValue({});
  sign.mockReset().mockResolvedValue('https://example.test/synthetic-signed-photo');
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.doUnmock('../shared/env.js');
  vi.doUnmock('@aws-sdk/client-s3');
  vi.doUnmock('@aws-sdk/s3-request-presigner');
  vi.resetModules();
  await fs.rm(scratch, { recursive: true, force: true });
});

describe('owned profile photo storage deletion', () => {
  it('removes actual synthetic local files and is idempotent', async () => {
    const api = await storage();
    for (let cycle = 0; cycle < 8; cycle += 1) {
      const key = await api.uploadProfilePhoto(owner, file);
      const local = path.join(scratch, 'uploads', key);
      expect(await fs.readFile(local)).toEqual(file.buffer);
      await api.deleteProfilePhoto(owner, key);
      await expect(fs.access(local)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(api.deleteProfilePhoto(owner, key)).resolves.toBeUndefined();
    }
    expect(await fs.readdir(path.join(scratch, 'uploads/profile-photos', owner))).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    'profile-photos/other/photo.jpg',
    'profile-photos/synthetic-owner/../other.jpg',
    'profile-photos/synthetic-owner/sub/photo.jpg',
    'profile-photos/synthetic-owner/%2e%2e.jpg',
    'https://example.test/profile-photos/synthetic-owner/photo.jpg',
    '/profile-photos/synthetic-owner/photo.jpg',
    'profile-photos/synthetic-owner/photo.jpg?extra=1',
    'profile-photos/synthetic-owner/photo\\other.jpg',
    'profile-photos/synthetic-owner/\0.jpg',
  ])('rejects unsafe or foreign destructive key %s before provider calls', async (key) => {
    const api = await storage('s3');
    await expect(api.deleteProfilePhoto(owner, key)).rejects.toThrow('invalid_profile_photo_key');
    expect(send).not.toHaveBeenCalled();
  });

  it('deletes the exact S3 key and a local fallback copy', async () => {
    const api = await storage('s3');
    const key = `profile-photos/${owner}/photo.jpg`;
    const local = path.join(scratch, 'uploads', key);
    await fs.mkdir(path.dirname(local), { recursive: true });
    await fs.writeFile(local, file.buffer);
    await api.deleteProfilePhoto(owner, key);
    const command = send.mock.calls[0][0];
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect(command.input).toEqual({ Bucket: 'synthetic-bucket', Key: key });
    await expect(fs.access(local)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('propagates provider deletion failures while removing a local fallback', async () => {
    const api = await storage('s3');
    const key = `profile-photos/${owner}/photo.jpg`;
    const local = path.join(scratch, 'uploads', key);
    await fs.mkdir(path.dirname(local), { recursive: true });
    await fs.writeFile(local, file.buffer);
    send.mockRejectedValueOnce(new Error('synthetic delete outage'));
    await expect(api.deleteProfilePhoto(owner, key)).rejects.toThrow('synthetic delete outage');
    await expect(fs.access(local)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('propagates local deletion failures instead of claiming deletion', async () => {
    const api = await storage();
    const key = await api.uploadProfilePhoto(owner, file);
    vi.spyOn(fs, 'unlink').mockRejectedValueOnce(
      Object.assign(new Error('synthetic access denial'), { code: 'EACCES' }),
    );
    await expect(api.deleteProfilePhoto(owner, key)).rejects.toThrow('synthetic access denial');
    expect(await fs.readFile(path.join(scratch, 'uploads', key))).toEqual(file.buffer);
  });

  it('preserves intentional local fallback when no S3 bucket is configured', async () => {
    const api = await storage('s3', null);
    const key = await api.uploadProfilePhoto(owner, file);
    await api.deleteProfilePhoto(owner, key);
    expect(send).not.toHaveBeenCalled();
  });

  it('distinguishes a missing key from a provider lookup outage', async () => {
    const api = await storage('s3');
    const key = `profile-photos/${owner}/photo.jpg`;
    send.mockRejectedValueOnce(
      Object.assign(new Error('synthetic missing object'), { name: 'NotFound' }),
    );
    await expect(api.resolveProfilePhotoDisplayUrl(key)).resolves.toBeNull();
    send.mockRejectedValueOnce(
      Object.assign(new Error('synthetic outage'), { name: 'ServiceUnavailable' }),
    );
    await expect(api.resolveProfilePhotoDisplayUrl(key)).rejects.toThrow('synthetic outage');
    expect(send.mock.calls[0][0]).toBeInstanceOf(HeadObjectCommand);
  });

  it('does not turn signing or local lookup failures into missing references', async () => {
    const api = await storage('s3');
    const key = `profile-photos/${owner}/photo.jpg`;
    sign.mockRejectedValueOnce(new Error('synthetic signing outage'));
    await expect(api.resolveProfilePhotoDisplayUrl(key)).rejects.toThrow(
      'synthetic signing outage',
    );
    vi.spyOn(fs, 'access').mockRejectedValueOnce(
      Object.assign(new Error('synthetic lookup denial'), { code: 'EACCES' }),
    );
    await expect(api.resolveProfilePhotoDisplayUrl(key)).rejects.toThrow('synthetic lookup denial');
  });
});
