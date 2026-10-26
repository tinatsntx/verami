import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { describeDb } from '../testUtils/describeDb';
import { ensureDatabaseReady } from '../testUtils/ensureDatabaseReady';

process.env.JWT_SECRET = 'test-jwt-secret';

describeDb('first intake photo with real persistence', () => {
  const userId = randomUUID();
  const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET!);
  const app = createApp();
  let storedKey: string | undefined;

  beforeAll(async () => {
    await ensureDatabaseReady();
    await prisma.user.create({ data: { id: userId, email: `photo-${userId}@example.com` } });
    await prisma.intakeDraft.create({ data: {
      userId, currentStep: 'media',
      payload: { basics: { displayName: 'Synthetic Member', birthdate: '1990-01-01' } },
    } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: userId } });
    if (storedKey?.startsWith(`profile-photos/${userId}/`) && !storedKey.includes('..')) {
      await fs.unlink(path.resolve(process.cwd(), 'uploads', storedKey)).catch(() => undefined);
    }
  });

  it('stores and serves the first photo before submission while keeping consent disabled', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7GkAAAAASUVORK5CYII=', 'base64');
    const upload = await request(app).post('/v1/me/profile/photos/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', png, { filename: 'synthetic.png', contentType: 'image/png' });
    expect(upload.status).toBe(200);
    expect(upload.body.photos).toHaveLength(1);

    const member = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { profile: true, intakeDraft: true } });
    storedKey = (member.profile?.photos as string[])[0];
    expect(member.intakeComplete).toBe(false);
    expect(member.intakeDraft).toMatchObject({ status: 'DRAFT', currentStep: 'media' });
    expect(member.profile).toMatchObject({ displayName: 'Synthetic Member', consentMatchmaking: false, consentVerification: false });

    const photoPath = new URL(upload.body.photos[0]).pathname;
    const reload = await request(app).get('/v1/me/profile/photos').set('Authorization', `Bearer ${token}`);
    expect(reload.status).toBe(200);
    expect(new URL(reload.body.photos[0]).pathname).toBe(photoPath);
    const photo = await request(app).get(photoPath);
    expect(photo.status).toBe(200);
    expect(photo.headers['content-type']).toContain('image/png');
    expect(photo.body).toEqual(png);

    const remove = await request(app).delete('/v1/me/profile/photos/0').set('Authorization', `Bearer ${token}`);
    expect(remove.status).toBe(200);
    expect(remove.body.photos).toEqual([]);
    expect((await prisma.profile.findUniqueOrThrow({ where: { userId } })).photos).toEqual([]);
  });
});
