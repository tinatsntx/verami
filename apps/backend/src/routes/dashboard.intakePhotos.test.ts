import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/userActivity', () => ({ recordUserActivity: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../services/profilePhotoStorage', async () => ({
  ...await vi.importActual<typeof import('../services/profilePhotoStorage')>('../services/profilePhotoStorage'),
  uploadProfilePhoto: vi.fn(),
  createProfilePhotoStorageKey: vi.fn(),
  deleteProfilePhoto: vi.fn().mockResolvedValue(undefined),
  resolveProfilePhotoDisplayUrl: vi.fn(async (value: string) =>
    value.startsWith('https:') ? value : `/uploads/${value}`),
}));

import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { uploadProfilePhoto, createProfilePhotoStorageKey, deleteProfilePhoto, resolveProfilePhotoDisplayUrl } from '../services/profilePhotoStorage';

process.env.JWT_SECRET = 'test-jwt-secret';
const photoId = (ref: string) => createHash('sha256').update(ref).digest('hex');
const userId = '11111111-1111-4111-8111-111111111111';
const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET);
const app = createApp();
const userFind = vi.spyOn(prisma.user, 'findUnique');
const draftFind = vi.spyOn(prisma.intakeDraft, 'findUnique');
const profileUpsert = vi.spyOn(prisma.profile, 'upsert');
const profileUpdate = vi.spyOn(prisma.profile, 'update');
const profileFind = vi.spyOn(prisma.profile, 'findUnique');
const transaction = vi.spyOn(prisma, '$transaction');
const journalFind = vi.spyOn(prisma.profilePhotoUpload, 'findMany');
const journalCreate = vi.spyOn(prisma.profilePhotoUpload, 'create');
const journalDelete = vi.spyOn(prisma.profilePhotoUpload, 'delete');
const journalCount = vi.spyOn(prisma.profilePhotoUpload, 'count');
const journalGet = vi.spyOn(prisma.profilePhotoUpload, 'findUnique');
const journalMark = vi.spyOn(prisma.profilePhotoUpload, 'updateMany');
let pending: Array<{ userId: string; storageKey: string; cleanupRequired?: boolean }> = [];
let profile: { photos: string[] } | null;

describe('profile photos before intake submission', () => {
  beforeEach(() => {
    vi.mocked(deleteProfilePhoto).mockReset().mockResolvedValue(undefined);
    vi.mocked(resolveProfilePhotoDisplayUrl).mockReset().mockImplementation(async (value: string) =>
      value.startsWith('https:') ? value : `/uploads/${value}`);
    profile = null;
    vi.mocked(createProfilePhotoStorageKey).mockReset().mockReturnValue(`profile-photos/${userId}/photo.jpg`);
    vi.mocked(uploadProfilePhoto).mockReset().mockImplementation(async (_user, _file, key) => key!);
    pending = [];
    journalFind.mockImplementation(() => Promise.resolve(pending.filter((item) => item.cleanupRequired)) as never);
    journalCount.mockImplementation(() => Promise.resolve(pending.length) as never);
    journalGet.mockImplementation((args) => Promise.resolve(pending.find((item) => item.storageKey === args.where.storageKey) ?? null) as never);
    journalMark.mockImplementation(() => {
      pending.forEach((item) => { item.cleanupRequired = true; });
      return Promise.resolve({ count: pending.length }) as never;
    });
    journalCreate.mockImplementation((args) => {
      pending.push(args.data as { userId: string; storageKey: string });
      return Promise.resolve(args.data) as never;
    });
    journalDelete.mockImplementation((args) => {
      pending = pending.filter((item) => item.storageKey !== args.where.storageKey);
      return Promise.resolve({}) as never;
    });
    let queue = Promise.resolve();
    transaction.mockImplementation((callback: any) => {
      const result = queue.then(() => callback({
        $queryRaw: vi.fn().mockResolvedValue([{ id: userId }]),
        profile: { findUnique: profileFind, update: profileUpdate },
        profilePhotoUpload: {
          delete: journalDelete, create: journalCreate, findMany: journalFind,
          findUnique: journalGet, count: journalCount, updateMany: journalMark,
        },
      }));
      queue = result.then(() => undefined, () => undefined);
      return result as never;
    });
    profileFind.mockImplementation(() => Promise.resolve(profile) as never);
    userFind.mockImplementation(() => Promise.resolve({
      id: userId, email: 'synthetic@example.com', intakeComplete: false,
      planStatus: 'inactive', membershipActiveUntil: null,
      membershipSource: null, paypalSubscriptionId: null, profile,
    }) as never);
    draftFind.mockResolvedValue({ payload: { basics: {
      displayName: 'Synthetic Member', birthdate: '1990-01-01', relationshipIntent: 'long_term',
    } } } as never);
    profileUpsert.mockImplementation(() => {
      profile = { photos: [] };
      return Promise.resolve(profile) as never;
    });
    profileUpdate.mockImplementation((args) => {
      profile = { photos: args.data.photos as string[] };
      return Promise.resolve(profile) as never;
    });
  });

  it('lists an empty gallery without requiring or creating a submitted profile', async () => {
    const response = await request(app).get('/v1/me/profile/photos').set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ photos: [], limit: 3, remaining: 3 });
    expect(profileUpsert).not.toHaveBeenCalled();
  });

  it('uploads, reloads and removes a photo before submission without enabling consent', async () => {
    const response = await request(app).post('/v1/me/profile/photos/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('synthetic image bytes'), { filename: 'portrait.jpg', contentType: 'image/jpeg' });
    expect(response.status).toBe(200);
    expect(response.body.photos).toHaveLength(1);
    expect(draftFind).toHaveBeenCalledWith({ where: { userId } });
    expect(profileUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId },
      create: expect.objectContaining({ userId, displayName: 'Synthetic Member', consentMatchmaking: false, consentVerification: false }),
      update: {},
    }));
    expect(uploadProfilePhoto).toHaveBeenCalledWith(userId, expect.any(Object), `profile-photos/${userId}/photo.jpg`);
    const reloaded = await request(app).get('/v1/me/profile/photos').set('Authorization', `Bearer ${token}`);
    expect(reloaded.body.photos.map((url: string) => new URL(url).pathname))
      .toEqual(response.body.photos.map((url: string) => new URL(url).pathname));
    const removed = await request(app).delete('/v1/me/profile/photos/0').send({ photoId: photoId(profile!.photos.find((p) => p.startsWith('profile-photos/')) ?? profile!.photos[0]) }).set('Authorization', `Bearer ${token}`);
    expect(removed.status).toBe(200);
    expect(removed.body.photos).toEqual([]);
    expect(deleteProfilePhoto).toHaveBeenCalledWith(userId, `profile-photos/${userId}/photo.jpg`);
  });

  it('accepts a photo link using the same saved-basics path', async () => {
    const response = await request(app).post('/v1/me/profile/photos')
      .set('Authorization', `Bearer ${token}`).send({ url: 'https://example.com/portrait.jpg' });
    expect(response.status).toBe(200);
    expect(response.body.photos).toEqual(['https://example.com/portrait.jpg']);
  });

  it.each([null, {}, { displayName: 'Synthetic' }, { displayName: 'Synthetic', birthdate: '2020-01-01' }])(
    'gives an actionable error for missing or invalid saved basics: %j', async (basics) => {
      draftFind.mockResolvedValue({ payload: { basics } } as never);
      const response = await request(app).post('/v1/me/profile/photos')
        .set('Authorization', `Bearer ${token}`).send({ url: 'https://example.com/portrait.jpg' });
      expect(response.status).toBe(409);
      expect(response.body.error.message).toContain('Basics');
      expect(profileUpsert).not.toHaveBeenCalled();
      expect(profileUpdate).not.toHaveBeenCalled();
    },
  );

  it('preserves existing photos and enforces the plan limit', async () => {
    profile = { photos: ['https://example.com/1.jpg', 'https://example.com/2.jpg', 'https://example.com/3.jpg'] };
    const response = await request(app).post('/v1/me/profile/photos')
      .set('Authorization', `Bearer ${token}`).send({ url: 'https://example.com/4.jpg' });
    expect(response.status).toBe(403);
    expect(profileUpsert).not.toHaveBeenCalled();
    expect(profileUpdate).not.toHaveBeenCalled();
    expect(draftFind).not.toHaveBeenCalled();
  });

  it('rejects an unauthenticated upload without creating a profile', async () => {
    const response = await request(app).post('/v1/me/profile/photos/upload')
      .attach('file', Buffer.from('synthetic'), { filename: 'portrait.jpg', contentType: 'image/jpeg' });
    expect(response.status).toBe(401);
    expect(profileUpsert).not.toHaveBeenCalled();
    expect(uploadProfilePhoto).not.toHaveBeenCalled();
  });

  it('keeps the storage reference and quota occupied when backing deletion fails', async () => {
    const key = `profile-photos/${userId}/photo.jpg`;
    profile = { photos: [key] };
    vi.mocked(deleteProfilePhoto).mockRejectedValueOnce(new Error('synthetic provider outage'));
    const response = await request(app).delete('/v1/me/profile/photos/0').send({ photoId: photoId(profile!.photos.find((p) => p.startsWith('profile-photos/')) ?? profile!.photos[0]) }).set('Authorization', `Bearer ${token}`);
    expect(response.status).toBe(500);
    expect(profile.photos).toEqual([key]);
    expect(profileUpdate).not.toHaveBeenCalled();
    await request(app).delete('/v1/me/profile/photos/0').send({ photoId: photoId(profile!.photos.find((p) => p.startsWith('profile-photos/')) ?? profile!.photos[0]) }).set('Authorization', `Bearer ${token}`).expect(200);
    expect(profile.photos).toEqual([]);
  });

  it('removes linked URLs without deleting any provider object', async () => {
    profile = { photos: ['https://example.test/linked-photo.jpg'] };
    await request(app).delete('/v1/me/profile/photos/0').send({ photoId: photoId(profile!.photos.find((p) => p.startsWith('profile-photos/')) ?? profile!.photos[0]) }).set('Authorization', `Bearer ${token}`).expect(200);
    expect(deleteProfilePhoto).not.toHaveBeenCalled();
  });

  it('compensates an uploaded object when profile persistence fails', async () => {
    profile = { photos: [] };
    profileUpdate.mockRejectedValueOnce(new Error('synthetic persistence failure'));
    await request(app).post('/v1/me/profile/photos/upload').set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('synthetic bytes'), { filename: 'photo.jpg', contentType: 'image/jpeg' }).expect(500);
    expect(deleteProfilePhoto).toHaveBeenCalledWith(userId, `profile-photos/${userId}/photo.jpg`);
    expect(profile.photos).toEqual([]);
  });

  it('does not prune storage references when availability checking fails', async () => {
    const key = `profile-photos/${userId}/photo.jpg`;
    profile = { photos: [key] };
    vi.mocked(resolveProfilePhotoDisplayUrl).mockRejectedValueOnce(new Error('synthetic lookup outage'));
    await request(app).delete('/v1/me/profile/photos/0').send({ photoId: photoId(profile!.photos.find((p) => p.startsWith('profile-photos/')) ?? profile!.photos[0]) }).set('Authorization', `Bearer ${token}`).expect(500);
    expect(profile.photos).toEqual([key]);
    expect(profileUpdate).not.toHaveBeenCalled();
    expect(deleteProfilePhoto).not.toHaveBeenCalled();
  });

  it('deletes backing storage once when removing a normalized duplicate reference', async () => {
    const key = `profile-photos/${userId}/photo.jpg`;
    profile = { photos: [key, key] };
    await request(app).delete('/v1/me/profile/photos/0').send({ photoId: photoId(profile!.photos.find((p) => p.startsWith('profile-photos/')) ?? profile!.photos[0]) }).set('Authorization', `Bearer ${token}`).expect(200);
    expect(deleteProfilePhoto).toHaveBeenCalledTimes(1);
    expect(profile.photos).toEqual([]);
  });
  it('preserves both successful uploads arriving concurrently', async () => {
    profile = { photos: [] };
    vi.mocked(createProfilePhotoStorageKey)
      .mockReturnValueOnce(`profile-photos/${userId}/first.jpg`)
      .mockReturnValueOnce(`profile-photos/${userId}/second.jpg`);
    const responses = await Promise.all([1, 2].map((i) => request(app)
      .post('/v1/me/profile/photos/upload').set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from(`synthetic ${i}`), { filename: 'photo.jpg', contentType: 'image/jpeg' })));
    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    expect(profile.photos).toEqual([`profile-photos/${userId}/first.jpg`, `profile-photos/${userId}/second.jpg`]);
    expect(deleteProfilePhoto).not.toHaveBeenCalled();
  });

  it('rechecks capacity under the lock before creating the losing concurrent upload', async () => {
    profile = { photos: ['https://example.test/one.jpg', 'https://example.test/two.jpg'] };
    vi.mocked(createProfilePhotoStorageKey)
      .mockReturnValueOnce(`profile-photos/${userId}/first.jpg`)
      .mockReturnValueOnce(`profile-photos/${userId}/second.jpg`);
    const responses = await Promise.all([1, 2].map((i) => request(app)
      .post('/v1/me/profile/photos/upload').set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from(`synthetic ${i}`), { filename: 'photo.jpg', contentType: 'image/jpeg' })));
    expect(responses.map((r) => r.status).sort()).toEqual([200, 403]);
    expect(profile.photos).toHaveLength(3);
    expect(uploadProfilePhoto).toHaveBeenCalledTimes(1);
    expect(deleteProfilePhoto).not.toHaveBeenCalled();
  });

  it('keeps a durable recovery key when persistence and immediate storage cleanup both fail', async () => {
    profile = { photos: [] };
    profileUpdate.mockRejectedValueOnce(new Error('synthetic DB write failure'));
    vi.mocked(deleteProfilePhoto).mockRejectedValueOnce(new Error('synthetic storage outage'));
    await request(app).post('/v1/me/profile/photos/upload').set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('synthetic'), { filename: 'photo.jpg', contentType: 'image/jpeg' }).expect(500);
    expect(pending).toEqual([{ userId, storageKey: `profile-photos/${userId}/photo.jpg`, cleanupRequired: true }]);
    expect(journalCreate.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(uploadProfilePhoto).mock.invocationCallOrder[0]);
    await request(app).post('/v1/me/profile/photos').set('Authorization', `Bearer ${token}`)
      .send({ url: 'https://example.test/new.jpg' }).expect(200);
    expect(deleteProfilePhoto).toHaveBeenCalledTimes(2);
    expect(pending).toEqual([]);
    expect(profile.photos).toEqual(['https://example.test/new.jpg']);
  });

  it('does not create another blob while a previous cleanup is still failing', async () => {
    profile = { photos: [] };
    pending = [{ userId, storageKey: `profile-photos/${userId}/pending.jpg`, cleanupRequired: true }];
    vi.mocked(deleteProfilePhoto).mockRejectedValue(new Error('synthetic storage outage'));
    await request(app).post('/v1/me/profile/photos/upload').set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('synthetic'), { filename: 'photo.jpg', contentType: 'image/jpeg' }).expect(500);
    expect(uploadProfilePhoto).not.toHaveBeenCalled();
    expect(journalCreate).not.toHaveBeenCalled();
    expect(pending).toHaveLength(1);
  });

  it.each([false, true])('removes every equivalent display reference before deleting its owned blob (URL first: %s)', async (urlFirst) => {
    const key = `profile-photos/${userId}/photo.jpg`;
    const url = `https://gallery.example.test/uploads/${key}`;
    profile = { photos: urlFirst ? [url, key] : [key, url] };
    const response = await request(app).delete('/v1/me/profile/photos/0').send({ photoId: photoId(profile!.photos.find((p) => p.startsWith('profile-photos/')) ?? profile!.photos[0]) })
      .set('Host', 'gallery.example.test').set('X-Forwarded-Proto', 'https')
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(response.body.photos).toEqual([]);
    expect(profile.photos).toEqual([]);
    expect(deleteProfilePhoto).toHaveBeenCalledTimes(1);
  });

  it('groups a signed URL alias with its owned key despite rotated signature parameters', async () => {
    const key = `profile-photos/${userId}/photo.jpg`;
    profile = { photos: [key, `https://bucket.example.test/${key}?signature=previous`] };
    vi.mocked(resolveProfilePhotoDisplayUrl).mockImplementationOnce(async () =>
      `https://bucket.example.test/${key}?signature=current`)
      .mockImplementationOnce(async (value) => value)
      .mockImplementationOnce(async () => `https://bucket.example.test/${key}?signature=next`)
      .mockImplementationOnce(async (value) => value);
    const response = await request(app).delete('/v1/me/profile/photos/0').send({ photoId: photoId(profile!.photos.find((p) => p.startsWith('profile-photos/')) ?? profile!.photos[0]) })
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(response.body.photos).toEqual([]);
    expect(deleteProfilePhoto).toHaveBeenCalledWith(userId, key);
  });

  it.each([0, 1])('deletes the photo at GET index %s despite a rotated signed URL alias', async (index) => {
    const key = `profile-photos/${userId}/first.jpg`;
    const other = `profile-photos/${userId}/second.jpg`;
    const signed = `https://bucket.example.test/${key}?signature=previous`;
    profile = { photos: [key, signed, other] };
    let signature = 0;
    vi.mocked(resolveProfilePhotoDisplayUrl).mockImplementation(async (value) =>
      value.startsWith('https:') ? value : `https://bucket.example.test/${value}?signature=${++signature}`);
    const listed = await request(app).get('/v1/me/profile/photos')
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(listed.body.photos.map((url: string) => new URL(url).pathname)).toEqual([`/${key}`, `/${other}`]);
    const deleted = await request(app).delete(`/v1/me/profile/photos/${index}`).send({ photoId: listed.body.photoIds[index] })
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(deleteProfilePhoto).toHaveBeenCalledTimes(1);
    expect(deleteProfilePhoto).toHaveBeenCalledWith(userId, index === 0 ? key : other);
    expect(deleted.body.photos.map((url: string) => new URL(url).pathname))
      .toEqual([new URL(listed.body.photos[index === 0 ? 1 : 0]).pathname]);
    expect(profile.photos).toEqual(index === 0 ? [other] : [key, signed]);
  });

  it('groups before applying the gallery limit and prefers a fresh owned URL', async () => {
    const key = `profile-photos/${userId}/first.jpg`;
    const signed = `https://bucket.example.test/${key}?signature=expired`;
    const second = 'https://example.test/second.jpg';
    const third = 'https://example.test/third.jpg';
    profile = { photos: [signed, second, third, key] };
    vi.mocked(resolveProfilePhotoDisplayUrl).mockImplementation(async (value) =>
      value === key ? `https://bucket.example.test/${key}?signature=fresh` : value);
    const listed = await request(app).get('/v1/me/profile/photos')
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(listed.body.photos).toEqual([`https://bucket.example.test/${key}?signature=fresh`, second, third]);
    await request(app).delete('/v1/me/profile/photos/0').send({ photoId: photoId(profile!.photos.find((p) => p.startsWith('profile-photos/')) ?? profile!.photos[0]) })
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(profile.photos).toEqual([second, third]);
    expect(deleteProfilePhoto).toHaveBeenCalledWith(userId, key);
  });

  it('reserves upload capacity after pruning a missing object under the lock', async () => {
    const missing = `profile-photos/${userId}/missing.jpg`;
    const first = 'https://example.test/one.jpg';
    const second = 'https://example.test/two.jpg';
    profile = { photos: [first, missing, second] };
    vi.mocked(resolveProfilePhotoDisplayUrl).mockImplementation(async (value) =>
      value === missing ? null : value.startsWith('https:') ? value : `/uploads/${value}`);
    await request(app).post('/v1/me/profile/photos/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('synthetic image bytes'), { filename: 'portrait.jpg', contentType: 'image/jpeg' })
      .expect(200);
    expect(profile.photos).toEqual([first, second, `profile-photos/${userId}/photo.jpg`]);
    expect(uploadProfilePhoto).toHaveBeenCalledTimes(1);
    expect(pending).toEqual([]);
    expect(profileUpdate.mock.calls[0][0].data.photos).toEqual([first, second]);
  });

  it('uses the displayed logical-photo count for upload quota too', async () => {
    const key = `profile-photos/${userId}/first.jpg`;
    const other = 'https://example.test/second.jpg';
    const alias = `https://bucket.example.test/${key}?signature=previous`;
    profile = { photos: [key, alias, other] };
    vi.mocked(resolveProfilePhotoDisplayUrl).mockImplementation(async (value) =>
      value.startsWith('https:') ? value : `https://bucket.example.test/${value}?signature=fresh`);
    const listed = await request(app).get('/v1/me/profile/photos')
      .set('Authorization', `Bearer ${token}`).expect(200);
    expect(listed.body).toMatchObject({ remaining: 1 });
    const uploaded = await request(app).post('/v1/me/profile/photos/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('synthetic image bytes'), { filename: 'portrait.jpg', contentType: 'image/jpeg' })
      .expect(200);
    expect(uploaded.body.photos).toHaveLength(3);
    expect(uploaded.body.remaining).toBe(0);
    expect(uploadProfilePhoto).toHaveBeenCalledTimes(1);
  });

  it('preserves refs and refuses deletion if grouping fails after the availability check', async () => {
    const key = `profile-photos/${userId}/photo.jpg`;
    profile = { photos: [key, 'https://example.test/second.jpg'] };
    vi.mocked(resolveProfilePhotoDisplayUrl)
      .mockResolvedValueOnce(`/uploads/${key}`)
      .mockResolvedValueOnce('https://example.test/second.jpg')
      .mockRejectedValueOnce(new Error('synthetic signing outage'));
    await request(app).delete('/v1/me/profile/photos/0').send({ photoId: photoId(profile!.photos.find((p) => p.startsWith('profile-photos/')) ?? profile!.photos[0]) })
      .set('Authorization', `Bearer ${token}`).expect(500);
    expect(deleteProfilePhoto).not.toHaveBeenCalled();
    expect(profileUpdate).not.toHaveBeenCalled();
    expect(profile.photos).toEqual([key, 'https://example.test/second.jpg']);
  });
  it('binds actual dashboard profile GET to the shown photo across transient signing failure before any journal cleanup', async () => {
    const a = `profile-photos/${userId}/a.jpg`;
    const b = `profile-photos/${userId}/b.jpg`;
    profile = { photos: [a, b] };
    pending = [{ userId, storageKey: `profile-photos/${userId}/pending.jpg`, cleanupRequired: true }];
    let aFails = true;
    vi.mocked(resolveProfilePhotoDisplayUrl).mockImplementation(async (value) => {
      if (value === a && aFails) throw new Error('synthetic signing failure');
      return `https://bucket.example.test/${value}?signature=rotating`;
    });
    const shown = await request(app).get('/v1/me/profile').set('Authorization', `Bearer ${token}`).expect(200);
    expect(shown.body.profile.photos).toEqual([`https://bucket.example.test/${b}?signature=rotating`]);
    expect(shown.body.profile.photoIds).toEqual([photoId(b)]);
    aFails = false;
    const stale = await request(app).delete('/v1/me/profile/photos/0')
      .set('Authorization', `Bearer ${token}`).send({ photoId: shown.body.profile.photoIds[0] }).expect(409);
    expect(stale.body.error).toMatchObject({ code: 'PHOTO_SELECTION_STALE', details: { photoIds: [photoId(a), photoId(b)] } });
    expect(profile.photos).toEqual([a, b]);
    expect(profileUpdate).not.toHaveBeenCalled();
    expect(deleteProfilePhoto).not.toHaveBeenCalled();
    expect(journalDelete).not.toHaveBeenCalled();
    expect(pending).toHaveLength(1);
  });

  it('requires photoId and never deletes by index alone', async () => {
    const key = `profile-photos/${userId}/a.jpg`;
    profile = { photos: [key] };
    await request(app).delete('/v1/me/profile/photos/0').set('Authorization', `Bearer ${token}`).expect(400);
    expect(profile.photos).toEqual([key]);
    expect(deleteProfilePhoto).not.toHaveBeenCalled();
  });

  it('rejects the former index after another gallery deletion without retrying', async () => {
    const a = `profile-photos/${userId}/a.jpg`;
    const b = `profile-photos/${userId}/b.jpg`;
    profile = { photos: [a, b] };
    const shown = await request(app).get('/v1/me/profile').set('Authorization', `Bearer ${token}`).expect(200);
    await request(app).delete('/v1/me/profile/photos/0').set('Authorization', `Bearer ${token}`)
      .send({ photoId: shown.body.profile.photoIds[0] }).expect(200);
    vi.mocked(deleteProfilePhoto).mockClear();
    const stale = await request(app).delete('/v1/me/profile/photos/1').set('Authorization', `Bearer ${token}`)
      .send({ photoId: shown.body.profile.photoIds[1] }).expect(409);
    expect(stale.body.error.details.photoIds).toEqual([photoId(b)]);
    expect(profile.photos).toEqual([b]);
    expect(deleteProfilePhoto).not.toHaveBeenCalled();
  });

  it('keeps an unresolved journal row while allowing link add and deletion of a different photo', async () => {
    const key = `profile-photos/${userId}/a.jpg`;
    const orphan = `profile-photos/${userId}/orphan.jpg`;
    profile = { photos: [key] };
    pending = [{ userId, storageKey: orphan, cleanupRequired: true }];
    vi.mocked(deleteProfilePhoto).mockImplementation(async (_userId, storageKey) => {
      if (storageKey === orphan) throw new Error('synthetic cleanup outage');
    });
    const added = await request(app).post('/v1/me/profile/photos').set('Authorization', `Bearer ${token}`)
      .send({ url: 'https://example.test/new.jpg' }).expect(200);
    expect(added.body.photoIds).toEqual([photoId(key), photoId('https://example.test/new.jpg')]);
    await request(app).delete('/v1/me/profile/photos/0').set('Authorization', `Bearer ${token}`)
      .send({ photoId: added.body.photoIds[0] }).expect(200);
    expect(profile.photos).toEqual(['https://example.test/new.jpg']);
    expect(pending).toEqual([{ userId, storageKey: orphan, cleanupRequired: true }]);
    expect(journalDelete).not.toHaveBeenCalled();
    expect(journalMark).toHaveBeenCalledWith({ where: { storageKey: orphan, userId }, data: { cleanupRequired: true } });
  });

  it('keeps owned identity stable across signed URL rotation and alias ordering', async () => {
    const key = `profile-photos/${userId}/a.jpg`;
    const alias = `https://bucket.example.test/${key}?signature=stored`;
    profile = { photos: [alias, key] };
    let signature = 0;
    vi.mocked(resolveProfilePhotoDisplayUrl).mockImplementation(async (value) =>
      value === key ? `https://bucket.example.test/${key}?signature=${++signature}` : value);
    const first = await request(app).get('/v1/me/profile').set('Authorization', `Bearer ${token}`).expect(200);
    profile.photos.reverse();
    const second = await request(app).get('/v1/me/profile').set('Authorization', `Bearer ${token}`).expect(200);
    expect(first.body.profile.photos).not.toEqual(second.body.profile.photos);
    expect(first.body.profile.photoIds).toEqual([photoId(key)]);
    expect(second.body.profile.photoIds).toEqual(first.body.profile.photoIds);
    await request(app).delete('/v1/me/profile/photos/0').set('Authorization', `Bearer ${token}`)
      .send({ photoId: first.body.profile.photoIds[0] }).expect(200);
    expect(profile.photos).toEqual([]);
    expect(deleteProfilePhoto).toHaveBeenCalledTimes(1);
    expect(deleteProfilePhoto).toHaveBeenCalledWith(userId, key);
  });

  it('serializes competing deletes and rejects the stale rendered identity under the lock', async () => {
    const a = `profile-photos/${userId}/a.jpg`;
    const b = `profile-photos/${userId}/b.jpg`;
    profile = { photos: [a, b] };
    const shown = await request(app).get('/v1/me/profile').set('Authorization', `Bearer ${token}`).expect(200);
    const results = await Promise.all([1, 2].map(() => request(app).delete('/v1/me/profile/photos/0')
      .set('Authorization', `Bearer ${token}`).send({ photoId: shown.body.profile.photoIds[0] })));
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(profile.photos).toEqual([b]);
    expect(deleteProfilePhoto).toHaveBeenCalledTimes(1);
    expect(deleteProfilePhoto).toHaveBeenCalledWith(userId, a);
    expect(results.find((result) => result.status === 409)?.body.error.details.photoIds).toEqual([photoId(b)]);
  });

  it('does not create a blob when concurrent cleanup becomes unresolved after reservation', async () => {
    profile = { photos: [] };
    const orphan = `profile-photos/${userId}/concurrent-orphan.jpg`;
    journalCreate.mockImplementationOnce((args) => {
      pending.push(args.data as { userId: string; storageKey: string });
      pending.push({ userId, storageKey: orphan, cleanupRequired: true });
      return Promise.resolve(args.data) as never;
    });
    vi.mocked(deleteProfilePhoto).mockImplementation(async (_user, key) => {
      if (key === orphan) throw new Error('synthetic cleanup outage');
    });
    await request(app).post('/v1/me/profile/photos/upload').set('Authorization', `Bearer ${token}`)
      .attach('file', Buffer.from('synthetic'), { filename: 'photo.jpg', contentType: 'image/jpeg' }).expect(500);
    expect(uploadProfilePhoto).not.toHaveBeenCalled();
    expect(profile.photos).toEqual([]);
    expect(pending).toContainEqual({ userId, storageKey: orphan, cleanupRequired: true });
  });

  it('keeps the full over-limit gallery aligned and removable after a stale selection', async () => {
    const keys = ['a', 'b', 'c', 'd', 'e'].map((name) => `profile-photos/${userId}/${name}.jpg`);
    profile = { photos: [...keys] };
    const shown = await request(app).get('/v1/me/profile').set('Authorization', `Bearer ${token}`).expect(200);
    expect(shown.body.profile.photoLimit).toBe(3);
    expect(shown.body.profile.photoIds).toEqual(keys.map(photoId));
    const stale = await request(app).delete('/v1/me/profile/photos/0').set('Authorization', `Bearer ${token}`)
      .send({ photoId: shown.body.profile.photoIds[1] }).expect(409);
    const refreshed = stale.body.error.details;
    expect(refreshed).toMatchObject({ limit: 3, remaining: 0, tier: 'FREE_CORE' });
    expect(refreshed.photos.map((url: string) => new URL(url).pathname)).toEqual(keys.map((key) => `/uploads/${key}`));
    expect(refreshed.photoIds).toEqual(keys.map(photoId));
    expect(profile.photos).toEqual(keys);
    expect(deleteProfilePhoto).not.toHaveBeenCalled();
    // A new explicit selection can remove every extra photo, including the last index.
    const removedLast = await request(app).delete('/v1/me/profile/photos/4').set('Authorization', `Bearer ${token}`)
      .send({ photoId: refreshed.photoIds[4] }).expect(200);
    expect(removedLast.body.photoIds).toEqual(keys.slice(0, 4).map(photoId));
    expect(removedLast.body.remaining).toBe(0);
    const removedNext = await request(app).delete('/v1/me/profile/photos/3').set('Authorization', `Bearer ${token}`)
      .send({ photoId: removedLast.body.photoIds[3] }).expect(200);
    expect(removedNext.body.photoIds).toEqual(keys.slice(0, 3).map(photoId));
    expect(profile.photos).toEqual(keys.slice(0, 3));
    expect(deleteProfilePhoto).toHaveBeenCalledTimes(2);
    expect(deleteProfilePhoto).toHaveBeenNthCalledWith(1, userId, keys[4]);
    expect(deleteProfilePhoto).toHaveBeenNthCalledWith(2, userId, keys[3]);
  });

});
