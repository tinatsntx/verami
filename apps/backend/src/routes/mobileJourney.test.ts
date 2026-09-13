import { assertJourneyTestDatabase } from '../testUtils/assertJourneyTestDatabase';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { getOptionalEnv } from '../shared/env';
import { describeDb } from '../testUtils/describeDb';
import { recordMobileEvent, mobileEventVisible } from '../services/mobileEvents';
import { deliverMobilePushBatch, type PushSender } from '../services/mobilePush';
import { blockMember } from '../services/memberBlocks';

describeDb('mobile journey: pagination, duplicate-safe sends and delivery privacy', () => {
  const ids = Array.from({ length: 9 }, () => randomUUID());
  const email = `${ids[0]}@example.invalid`;
  const secret = getOptionalEnv('JWT_SECRET') || 'test-jwt-secret';
  const token = jwt.sign({ sub: ids[0] }, secret);
  const app = createApp();
  let matchId: string, deviceId: string, sessionId: string;
  const auth = () => ({ Authorization: `Bearer ${token}` });
  beforeAll(async () => {
    assertJourneyTestDatabase();
    vi.stubEnv('JWT_SECRET', secret); vi.stubEnv('NATIVE_JOURNEY_ENABLED', 'true'); vi.stubEnv('NATIVE_PUSH_ENABLED', 'true');
    for (const [i, id] of ids.entries()) await prisma.user.create({ data: { id, email: i === 0 ? email : `${id}@example.invalid`, intakeComplete: true, phoneVerified: true, phoneVerifiedAt: new Date(), selfieStatus: 'approved', faceCheckStatus: 'passed', planStatus: 'active_paid', profile: { create: { displayName: `Member ${i}`, birthdate: new Date('1995-01-01') } } } });
    for (const id of ids.slice(1, 8)) {
      const match = await prisma.match.create({ data: { a: ids[0], b: id, status: 'chat_open', aChatConfirmedAt: new Date(), bChatConfirmedAt: new Date(), chatOpenedAt: new Date() } });
      matchId ??= match.id;
    }
    await prisma.credentialClaim.create({ data: { userId: ids[1], type: "license", label: "Private credential", method: "domain_email", licenseNumber: "PRIVATE-LICENSE-123", verificationEmail: "private@example.edu", verificationTokenHash: "PRIVATE-TOKEN-HASH" } });
    await prisma.matchMessage.createMany({ data: Array.from({ length: 123 }, (_, i) => ({ matchId, senderId: ids[1], body: `History ${i}`, createdAt: new Date(Date.now() - (123 - i) * 1000) })) });
    const session = await prisma.nativeSession.create({ data: { userId: ids[0], expiresAt: new Date(Date.now() + 86400_000) } }); sessionId = session.id;
    const device = await prisma.mobileDevice.create({ data: { userId: ids[0], sessionId, token: 'a'.repeat(64), environment: 'sandbox' } }); deviceId = device.id;
    await prisma.notificationPreference.create({ data: { userId: ids[0], enabled: true } });
  });
  afterAll(async () => {
    await prisma.match.deleteMany({ where: { a: { in: ids } } });
    await prisma.domainEvent.deleteMany({ where: { payload: { path: ['senderId'], equals: ids[0] } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    vi.unstubAllEnvs();
  });
  it('returns all seven connections across stable pages without exposing another member’s private fields', async () => {
    const first = await request(app).get('/v1/me/connections?limit=5').set(auth()).expect(200);
    const second = await request(app).get('/v1/me/connections').query({ limit: 5, before: first.body.nextCursor }).set(auth()).expect(200);
    expect(first.body.connections).toHaveLength(5); expect(second.body.connections).toHaveLength(2);
    expect(new Set([...first.body.connections, ...second.body.connections].map(x => x.matchId)).size).toBe(7);
    expect([...first.body.connections, ...second.body.connections].some(connection => connection.partnerId === ids[1])).toBe(true);
    expect(JSON.stringify([first.body, second.body])).not.toMatch(/example.invalid|scoringKey|partnerFeedback|PRIVATE-LICENSE|PRIVATE-TOKEN|private@example.edu|verificationEmail|licenseNumber/);
  });
  it('opens at the newest 100 messages and retrieves older history without overlap', async () => {
    const query = { email, matchId, limit: 100 };
    const first = await request(app).get('/v1/matches/chat/messages').query(query).set(auth()).expect(200);
    expect(first.body.messages).toHaveLength(100); expect(first.body.messages.at(-1).body).toBe('History 122');
    const second = await request(app).get('/v1/matches/chat/messages').query({ ...query, before: first.body.nextCursor }).set(auth()).expect(200);
    expect(second.body.messages).toHaveLength(23); expect(second.body.messages[0].body).toBe('History 0');
    expect(new Set([...first.body.messages, ...second.body.messages].map(x => x.id)).size).toBe(123);
    await request(app).get('/v1/matches/chat/messages').query({ ...query, before: 'invalid' }).set(auth()).expect(400);
    await request(app).get('/v1/matches/chat/messages').query(query).set('Authorization', `Bearer ${jwt.sign({ sub: ids[8] }, secret)}`).expect(403);
  });
  it('deduplicates concurrent retries and rejects reuse with different text', async () => {
    const body = { email, matchId, body: 'How was your weekend?', clientRequestId: randomUUID() };
    const sends = await Promise.all([request(app).post('/v1/matches/chat/messages').set(auth()).send(body), request(app).post('/v1/matches/chat/messages').set(auth()).send(body)]);
    expect(sends.map(r => r.status)).toEqual([200, 200]); expect(sends[0].body.message.id).toBe(sends[1].body.message.id);
    expect(await prisma.matchMessage.count({ where: { matchId, clientRequestId: body.clientRequestId } })).toBe(1);
    await request(app).post('/v1/matches/chat/messages').set(auth()).send({ ...body, body: 'Changed message' }).expect(409);
  });
  it('records read position monotonically', async () => {
    const messages = await prisma.matchMessage.findMany({ where: { matchId }, orderBy: { createdAt: 'asc' } });
    for (const message of [messages.at(-1)!, messages[0]]) await request(app).post(`/v1/me/matches/${matchId}/read`).set(auth()).send({ messageId: message.id }).expect(200);
    expect((await prisma.matchReadState.findUniqueOrThrow({ where: { userId_matchId: { userId: ids[0], matchId } } })).readThroughAt).toEqual(messages.at(-1)!.createdAt);
  });
  it('retries durable jobs and cancels them after a block without calling APNs', async () => {
    const event = await prisma.$transaction(tx => recordMobileEvent(tx, { userId: ids[0], matchId, kind: 'message', dedupeKey: randomUUID() }));
    const sender = vi.fn<Parameters<PushSender>, ReturnType<PushSender>>(async () => ({ status: 503 })); await deliverMobilePushBatch(sender);
    const job = await prisma.mobileDelivery.findUniqueOrThrow({ where: { eventId_deviceId: { eventId: event.id, deviceId } } });
    expect(job.attempts).toBe(1); expect(job.status).toBe('pending');
    expect(Object.keys(sender.mock.calls[0][0] as object).sort()).toEqual(['environment', 'eventId', 'kind', 'matchId', 'token']);
    await blockMember(ids[1], ids[0]);
    expect(await mobileEventVisible(ids[0], matchId)).toBe(false);
    expect(await mobileEventVisible(ids[8], matchId)).toBe(false);
    await prisma.mobileDelivery.update({ where: { id: job.id }, data: { nextAttemptAt: new Date(0) } });
    sender.mockClear(); await deliverMobilePushBatch(sender); expect(sender).not.toHaveBeenCalled();
    expect((await prisma.mobileDelivery.findUniqueOrThrow({ where: { id: job.id } })).status).toBe('cancelled');
    await request(app).get('/v1/matches/chat/messages').query({ email, matchId }).set(auth()).expect(404);
  });
  it('replays only authorized foreground events and rejects invalid stream cursors', async () => {
    await request(app).get('/v1/mobile/events').expect(401);
    await request(app).get('/v1/mobile/events').set(auth()).set('Last-Event-ID', 'bad').expect(400);
    await request(app).post('/v1/mobile/devices').set(auth()).send({ token: 'b'.repeat(64), environment: 'sandbox' }).expect(403);
    const own = await prisma.$transaction(tx => recordMobileEvent(tx, { userId: ids[0], kind: 'sync', dedupeKey: randomUUID() }));
    const other = await prisma.$transaction(tx => recordMobileEvent(tx, { userId: ids[8], kind: 'sync', dedupeKey: randomUUID() }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', resolve));
    const address = server.address() as { port: number }, abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 5000);
    try {
      const response = await fetch(`http://127.0.0.1:${address.port}/v1/mobile/events`, { headers: { ...auth(), 'Last-Event-ID': String(own.id - 1n) }, signal: abort.signal });
      const reader = response.body!.getReader(); let output = '';
      while (!output.includes(`id: ${own.id}\n`)) { const chunk = await reader.read(); if (chunk.done) break; output += new TextDecoder().decode(chunk.value); }
      expect(output).toContain(`id: ${own.id}\n`); expect(output).not.toContain(`id: ${other.id}\n`);
      await reader.cancel();
    } finally { clearTimeout(timeout); abort.abort(); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  });
  it('suppresses delivery for revoked sessions and disabled preferences', async () => {
    await prisma.nativeSession.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
    const event = await prisma.$transaction(tx => recordMobileEvent(tx, { userId: ids[0], kind: 'introduction', dedupeKey: randomUUID() }));
    expect(await prisma.mobileDelivery.count({ where: { eventId: event.id } })).toBe(0);
    await prisma.nativeSession.update({ where: { id: sessionId }, data: { revokedAt: null } });
    await prisma.notificationPreference.update({ where: { userId: ids[0] }, data: { enabled: false } });
    const muted = await prisma.$transaction(tx => recordMobileEvent(tx, { userId: ids[0], kind: 'introduction', dedupeKey: randomUUID() }));
    expect(await prisma.mobileDelivery.count({ where: { eventId: muted.id } })).toBe(0);
  });
});
