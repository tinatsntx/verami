import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { describeDb } from '../testUtils/describeDb';
import { assertJourneyTestDatabase } from '../testUtils/assertJourneyTestDatabase';
import { getOptionalEnv } from '../shared/env';

describeDb('member preference persistence and shared-client concurrency', () => {
  const ids = [randomUUID(), randomUUID()], app = createApp();
  const tokens = ids.map(sub => jwt.sign({ sub }, getOptionalEnv('JWT_SECRET') || 'test-jwt-secret'));
  const auth = (i = 0) => ({ Authorization: `Bearer ${tokens[i]}` });
  const get = () => request(app).get('/v1/me/preferences').set(auth());
  const patch = (revision: string, changes: object) => request(app).patch('/v1/me/preferences').set(auth()).send({ revision, changes });
  beforeAll(async () => {
    assertJourneyTestDatabase(); vi.stubEnv('NATIVE_MEMBER_SETTINGS_ENABLED', 'true'); vi.stubEnv('NATIVE_JOURNEY_ENABLED', 'true');
    await prisma.user.create({ data: { id: ids[0], email: `${ids[0]}@example.invalid`, intakeComplete: true, phoneVerified: true, phoneVerifiedAt: new Date(), selfieStatus: 'approved', profile: { create: { displayName: 'Member', birthdate: new Date('1990-01-01'), photos: ['https://example.invalid/photo.jpg'], consentMatchmaking: true, consentVerification: true } }, valuesMap: { create: { map: { city: 'Austin', state: 'TX', timezone: 'America/Chicago', values: ['Kindness'], interests: ['Coffee'], private_existing: { retained: true }, politics_consent: true, politics: { leaning: 'other', importance: 'somewhat', openness: 'yes' } } } }, preferences: { create: { ageMin: 25, ageMax: 45, maxDistanceKm: 50, dealbreakers: { legacy: 'kept' } } }, intakeDraft: { create: { status: 'SUBMITTED', submittedAt: new Date(), currentStep: 'review', payload: { account: { email: `${ids[0]}@example.invalid`, otpConsent: true }, media: { photos: ['https://example.invalid/photo.jpg'] }, review: { matchmakingConsent: true, verificationConsent: true, notesForMatchmaker: 'Private notes' }, basics: { genderIdentities: ['woman'] }, preferences: { politicalLeaning: 'other', politicalImportance: 'somewhat', politicalOpenness: 'yes', politicsConsent: true } } } } } });
    await prisma.user.create({ data: { id: ids[1], email: `${ids[1]}@example.invalid`, intakeComplete: false } });
  });
  afterAll(async () => { await prisma.adminAudit.deleteMany({ where: { entityId: { in: ids } } }); await prisma.user.deleteMany({ where: { id: { in: ids } } }); vi.unstubAllEnvs(); });
  it('requires auth and completed intake, and returns only editable settings', async () => {
    await request(app).get('/v1/me/preferences').expect(401);
    await request(app).get('/v1/me/preferences').set(auth(1)).expect(409);
    const response = await get().expect(200);
    expect(response.body.settings).toMatchObject({ ageMin: 25, ageMax: 45, values: ['Kindness'] });
    expect(JSON.stringify(response.body)).not.toMatch(/example.invalid|private_existing|Private notes|genderIdentities|photos/);
  });
  it('merges settings atomically without reopening onboarding or changing trust or photos', async () => {
    const initial = (await get()).body;
    const result = await patch(initial.revision, { ageMin: 28, interests: ['Books', 'Art'], typicalWeek: ['Weekend mornings'], smoking: 'no' }).expect(200);
    expect(result.body.revision).not.toBe(initial.revision);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ids[0] }, include: { preferences: true, valuesMap: true, profile: true, intakeDraft: true } });
    expect(user.intakeComplete).toBe(true); expect(user.phoneVerified).toBe(true); expect(user.selfieStatus).toBe('approved');
    expect(user.preferences?.ageMin).toBe(28); expect(user.valuesMap?.map).toMatchObject({ interests: ['Books', 'Art'], private_existing: { retained: true } });
    expect(user.intakeDraft?.status).toBe('SUBMITTED'); expect(user.intakeDraft?.payload).toMatchObject({ preferences: { ageMin: 28 }, review: { notesForMatchmaker: 'Private notes' }, basics: { genderIdentities: ['woman'] } });
    expect(user.profile?.photos).toEqual(['https://example.invalid/photo.jpg']);
    expect(user.preferences?.dealbreakers).toMatchObject({ legacy: 'kept', lifestyle: { smoking: 'no' } });
  });
  it('accepts a lost-response retry and rejects a conflicting stale write', async () => {
    const initial = (await get()).body;
    const body = { willingToTravelKm: 60, city: "  Austin  " };
    const first = await patch(initial.revision, body).expect(200);
    expect((await patch(initial.revision, body).expect(200)).body.revision).toBe(first.body.revision);
    await patch(initial.revision, { willingToTravelKm: 100 }).expect(409);
  });
  it('validates values and removes withdrawn political preferences from every active projection', async () => {
    const initial = (await get()).body;
    for (const changes of [{ ageMin: 50, ageMax: 30 }, { timezone: 'Mars/Olympus' }, { ageMin: 17 }, { willingToTravelKm: 501 }, { internalScore: 100 }]) await patch(initial.revision, changes).expect(400);
    const next = await patch(initial.revision, { politicsConsent: false, ageMin: null, budget: null }).expect(200);
    expect(next.body.settings).toMatchObject({ politicsConsent: false, politicalLeaning: null, ageMin: null });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ids[0] }, include: { intakeDraft: true, valuesMap: true } });
    expect(user.valuesMap?.map).toMatchObject({ politics_consent: false, politics: null });
    expect(JSON.stringify(user.intakeDraft?.payload)).not.toContain('politicalLeaning');
  });
  it('preserves preferences through concurrent website quick edits and detects location conflicts', async () => {
    const initial = (await get()).body;
    const results = await Promise.all([patch(initial.revision, { values: ['Kindness', 'Honesty'] }), request(app).patch('/v1/me/profile').set(auth()).send({ bio: 'My updated story' })]);
    expect(results.map(r => r.status)).toEqual([200, 200]);
    expect((await get()).body.settings.values).toEqual(['Kindness', 'Honesty']);
    const current = (await get()).body;
    await request(app).patch('/v1/me/profile').set(auth()).send({ city: 'Dallas' }).expect(200);
    await patch(current.revision, { city: 'Houston' }).expect(409);
  });
  it('rejects an older completed-intake submission before it can overwrite new preferences', async () => {
    const response = await request(app).post('/v1/intake/submit').set(auth()).send({
      account: { email: `${ids[0]}@example.invalid`, otpConsent: true }, basics: { displayName: 'Member', birthdate: '1990-01-01', relationshipIntent: 'long_term' },
      location: { city: 'Old city', availability: { timezone: 'America/Chicago' } }, preferences: { ageMin: 25, ageMax: 45 },
      dealbreakers: { lifestyle: { smoking: 'no', drinking: 'no', wantsKids: 'open' } }, media: { photos: [] }, review: { matchmakingConsent: true, verificationConsent: true },
    }).expect(409);
    expect(response.body.error.code).toBe('PREFERENCES_CHANGED');
    expect((await get()).body.settings.city).toBe('Dallas');
  });
  it('supports legacy members with no durable intake and respects capability flags', async () => {
    await prisma.user.update({ where: { id: ids[1] }, data: { intakeComplete: true } });
    const initial = await request(app).get('/v1/me/preferences').set(auth(1)).expect(200);
    await request(app).patch('/v1/me/preferences').set(auth(1)).send({ revision: initial.body.revision, changes: { city: 'Austin', timezone: 'America/Chicago' } }).expect(200);
    expect(await prisma.intakeDraft.findUnique({ where: { userId: ids[1] } })).toBeNull();
    vi.stubEnv('NATIVE_MEMBER_SETTINGS_ENABLED', 'false'); await get().expect(404);
  });
});
