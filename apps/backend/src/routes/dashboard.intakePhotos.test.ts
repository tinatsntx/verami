import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/userActivity', () => ({ recordUserActivity: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../services/profilePhotoStorage', async () => ({
  ...await vi.importActual<typeof import('../services/profilePhotoStorage')>('../services/profilePhotoStorage'),
  uploadProfilePhoto: vi.fn().mockResolvedValue('profile-photos/owner/photo.jpg'),
  resolveProfilePhotoDisplayUrl: vi.fn(async (value: string) =>
    value.startsWith('https:') ? value : `/uploads/${value}`),
}));

import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { uploadProfilePhoto } from '../services/profilePhotoStorage';

process.env.JWT_SECRET = 'test-jwt-secret';
const userId = '11111111-1111-4111-8111-111111111111';
const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET);
const app = createApp();
const userFind = vi.spyOn(prisma.user, 'findUnique');
const draftFind = vi.spyOn(prisma.intakeDraft, 'findUnique');
const profileUpsert = vi.spyOn(prisma.profile, 'upsert');
const profileUpdate = vi.spyOn(prisma.profile, 'update');
let profile: { photos: string[] } | null;

describe('profile photos before intake submission', () => {
  beforeEach(() => {
    profile = null;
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
    expect(uploadProfilePhoto).toHaveBeenCalledWith(userId, expect.any(Object));
    const reloaded = await request(app).get('/v1/me/profile/photos').set('Authorization', `Bearer ${token}`);
    expect(reloaded.body.photos.map((url: string) => new URL(url).pathname))
      .toEqual(response.body.photos.map((url: string) => new URL(url).pathname));
    const removed = await request(app).delete('/v1/me/profile/photos/0').set('Authorization', `Bearer ${token}`);
    expect(removed.status).toBe(200);
    expect(removed.body.photos).toEqual([]);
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
});
