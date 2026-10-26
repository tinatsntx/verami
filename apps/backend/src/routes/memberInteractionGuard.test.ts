import { assertJourneyTestDatabase } from '../testUtils/assertJourneyTestDatabase';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { getOptionalEnv } from '../shared/env';
import { describeDb } from '../testUtils/describeDb';
import { blockMember } from '../services/memberBlocks';

// The block guard against the real /v1/me and /v1/matches mounts, with the inputs that used to slip past it.
describeDb('member block guard on the real mounts', () => {
  const [viewer, blocker, friend, stranger] = Array.from({ length: 4 }, () => randomUUID());
  const ids = [viewer, blocker, friend, stranger];
  const email = `${viewer}@example.invalid`;
  const secret = getOptionalEnv('JWT_SECRET') || 'test-jwt-secret';
  const app = createApp();
  const auth = (sub = viewer) => ({ Authorization: `Bearer ${jwt.sign({ sub }, secret)}` });
  let blockedMatchId: string, openMatchId: string, foreignMatchId: string;

  const expectUnavailable = (res: request.Response) => {
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).toMatch(/CONNECTION_UNAVAILABLE/);
    expect(JSON.stringify(res.body)).not.toMatch(/Blocker bio|Blocked chat line/);
  };

  beforeAll(async () => {
    assertJourneyTestDatabase();
    vi.stubEnv('JWT_SECRET', secret);
    for (const [i, id] of ids.entries()) {
      await prisma.user.create({ data: { id, email: i === 0 ? email : `${id}@example.invalid`, intakeComplete: true, phoneVerified: true, phoneVerifiedAt: new Date(), selfieStatus: 'approved', faceCheckStatus: 'passed', planStatus: 'active_paid', profile: { create: { displayName: `Member ${i}`, birthdate: new Date('1995-01-01'), bio: i === 1 ? 'Blocker bio' : `Bio ${i}` } } } });
    }
    const open = { status: 'chat_open', aChatConfirmedAt: new Date(), bChatConfirmedAt: new Date(), chatOpenedAt: new Date() };
    blockedMatchId = (await prisma.match.create({ data: { a: viewer, b: blocker, ...open } })).id;
    openMatchId = (await prisma.match.create({ data: { a: viewer, b: friend, ...open } })).id;
    foreignMatchId = (await prisma.match.create({ data: { a: friend, b: stranger, ...open } })).id;
    await prisma.matchMessage.create({ data: { matchId: blockedMatchId, senderId: blocker, body: 'Blocked chat line' } });
    await prisma.matchMessage.create({ data: { matchId: openMatchId, senderId: friend, body: 'Open chat line' } });
  });
  afterAll(async () => {
    await prisma.memberBlock.deleteMany({ where: { blockerId: { in: ids } } });
    await prisma.match.deleteMany({ where: { a: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    vi.unstubAllEnvs();
  });

  it('serves both connections before any block', async () => {
    await request(app).get(`/v1/me/matches/${blockedMatchId}/profile`).set(auth()).expect(200);
    const res = await request(app).get('/v1/matches/chat/messages').query({ email, matchId: blockedMatchId }).set(auth()).expect(200);
    expect(res.body.messages.map((m: { body: string }) => m.body)).toContain('Blocked chat line');
  });

  it('closes the profile, chat history and legacy routes to every decoy once blocked', async () => {
    await blockMember(blocker, viewer);
    const profile = `/v1/me/matches/${blockedMatchId}/profile`;
    // Clean input, decoy query ids (unknown, the caller's own open match), a decoy body id and a padded path id.
    expectUnavailable(await request(app).get(profile).set(auth()));
    expectUnavailable(await request(app).get(profile).query({ matchId: randomUUID() }).set(auth()));
    expectUnavailable(await request(app).get(profile).query({ matchId: openMatchId }).set(auth()));
    expectUnavailable(await request(app).get(profile).set(auth()).send({ matchId: openMatchId }));
    expectUnavailable(await request(app).get(`/v1/me/matches/%20${blockedMatchId}/profile`).set(auth()));
    expectUnavailable(await request(app).post(`/v1/me/matches/${blockedMatchId}/warm-intro-viewed`).query({ matchId: randomUUID() }).set(auth()).send({}));

    const history = '/v1/matches/chat/messages';
    expectUnavailable(await request(app).get(`${history}?matchId=%20${blockedMatchId}&email=${encodeURIComponent(email)}`).set(auth()));
    expectUnavailable(await request(app).get(`${history}?matchId=${blockedMatchId}%20&email=${encodeURIComponent(email)}`).set(auth()));
    expectUnavailable(await request(app).get(history).query({ email, matchId: blockedMatchId }).set(auth()).send({ matchId: openMatchId }));
    expectUnavailable(await request(app).get(`${history}?matchId=${openMatchId}&matchId=${blockedMatchId}&email=${encodeURIComponent(email)}`).set(auth()));
    // The blocker is shut out the same way.
    expectUnavailable(await request(app).get(`/v1/me/matches/${blockedMatchId}/profile`).query({ matchId: randomUUID() }).set(auth(blocker)));
  });

  it('closes date-stake actions for the blocked pair but still lets a hold be cancelled', async () => {
    const stake = await prisma.dateStake.create({ data: { matchId: blockedMatchId, initiatorId: viewer, counterpartId: blocker, amountCents: 2000, status: 'pending', graceWindowHours: 24 } });
    expectUnavailable(await request(app).post(`/api/date-stakes/${stake.id}/opt-in`).set(auth()).send({ optIn: true }));
    expectUnavailable(await request(app).post(`/api/stakes/${stake.id}/confirm-show`).set(auth()).send({}));
    expectUnavailable(await request(app).post('/api/date-stakes/initiate').set(auth()).send({ matchId: blockedMatchId, amountCents: 2000 }));
    const cancel = await request(app).post(`/api/date-stakes/${stake.id}/cancel`).set(auth()).send({});
    expect(cancel.status).not.toBe(404);
    await prisma.dateStake.deleteMany({ where: { id: stake.id } });
  });

  it('fails closed on malformed, unknown and foreign ids', async () => {
    expectUnavailable(await request(app).get('/v1/matches/chat/messages').query({ email, matchId: 'not-a-match' }).set(auth()));
    expectUnavailable(await request(app).get(`/v1/me/matches/${randomUUID()}/profile`).set(auth()));
    expectUnavailable(await request(app).get(`/v1/me/matches/${foreignMatchId}/profile`).set(auth()));
    expectUnavailable(await request(app).get('/v1/matches/chat/messages').query({ email, matchId: foreignMatchId }).set(auth()));
  });

  it('keeps unblocked connections working, including a padded id', async () => {
    const profile = await request(app).get(`/v1/me/matches/${openMatchId}/profile`).set(auth()).expect(200);
    expect(JSON.stringify(profile.body)).toContain('Bio 2');
    const res = await request(app).get(`/v1/matches/chat/messages?matchId=%20${openMatchId}&email=${encodeURIComponent(email)}`).set(auth()).expect(200);
    expect(res.body.messages.map((m: { body: string }) => m.body)).toEqual(['Open chat line']);
  });
});
