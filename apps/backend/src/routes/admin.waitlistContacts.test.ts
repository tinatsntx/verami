import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { exportWaitlistContacts } from '../services/emailPreferences';
vi.mock('../services/emailPreferences', async (original) => ({
  ...(await original<typeof import('../services/emailPreferences')>()),
  exportWaitlistContacts: vi.fn(),
}));
process.env.JWT_SECRET = 'test-jwt-secret';
describe('admin waitlist export authorization', () => {
  const app = createApp();
  afterEach(() => { vi.restoreAllMocks(); });
  it('requires admin before querying recipient consent', async () => {
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({ id: 'waitlist-admin' } as never);
    await request(app).get('/api/admin/waitlist/contacts').expect(401);
    const member = jwt.sign({ sub: 'waitlist-admin', roles: ['member'] }, process.env.JWT_SECRET!);
    await request(app)
      .get('/api/admin/waitlist/contacts')
      .set('Authorization', `Bearer ${member}`)
      .expect(403);
    expect(exportWaitlistContacts).not.toHaveBeenCalled();
  });
  it('returns filtered count and links without extra private fields', async () => {
    vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({ id: 'waitlist-admin' } as never);
    const items = [
      {
        email: 'consented@example.com',
        intent: null,
        zip: null,
        source: 'landing',
        joinedAt: '2026-08-07T12:00:00.000Z',
        consentedAt: '2026-08-07T12:01:00.000Z',
        unsubscribeUrl: 'https://intake.verami.app/unsubscribe#token=synthetic',
      },
    ];
    vi.mocked(exportWaitlistContacts).mockResolvedValue({ items, truncated: false });
    const admin = jwt.sign({ sub: 'waitlist-admin', roles: ['admin'] }, process.env.JWT_SECRET!);
    const response = await request(app)
      .get('/api/admin/waitlist/contacts?limit=25')
      .set('Authorization', `Bearer ${admin}`)
      .expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(exportWaitlistContacts).toHaveBeenCalledWith(25);
    expect(response.body).toEqual({
      ok: true,
      generatedAt: expect.any(String),
      count: 1,
      truncated: false,
      items,
    });
  });
});
