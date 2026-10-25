import { assertJourneyTestDatabase } from '../testUtils/assertJourneyTestDatabase';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { describeDb } from '../testUtils/describeDb';
import { getOptionalEnv } from '../shared/env';
import { generateDashboardConciergeReply } from '../services/dashboardConcierge';
import { recordConciergeActionCards } from '../services/agentPersonas';

vi.mock('../services/dashboardConcierge', async original => ({ ...await original<object>(), generateDashboardConciergeReply: vi.fn() }));
vi.mock('../services/agentPersonas', async original => {
  const actual = await original<typeof import('../services/agentPersonas')>();
  return { ...actual, recordConciergeActionCards: vi.fn(actual.recordConciergeActionCards) };
});
vi.mock('../services/conciergeOperatorContext', () => ({ buildConciergeOperatorContext: vi.fn(async () => ({ context: {} })) }));

const reply = { assistantText: 'Try asking about the trip they mentioned.', suggestions: ['How was the coast?'], source: 'fallback', fallbackReason: null, latencyMs: 1 };

// Concierge /message must never hold a database transaction (and its pooled connection) while it waits on the model.
describeDb('concierge message: model call outside the transaction', () => {
  const app = createApp();
  const ids: string[] = [];
  let member = '';
  let auth: Record<string, string> = {};
  let threadId = '';

  const idleInTransaction = async () => Number((await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE datname = current_database() AND state LIKE 'idle in transaction%'`)[0].n);
  const deferred = () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    return { gate, release };
  };
  const messagesFor = (clientRequestId: string) =>
    prisma.conversationMessage.findMany({ where: { threadId, clientRequestId }, orderBy: { createdAt: 'asc' } });

  beforeAll(async () => {
    assertJourneyTestDatabase();
    vi.stubEnv('CONCIERGE_MODE', 'all');
  });
  beforeEach(async () => {
    // A fresh member per test keeps the per-member rate limit and thread history independent.
    member = randomUUID(); ids.push(member);
    auth = { Authorization: `Bearer ${jwt.sign({ sub: member }, getOptionalEnv('JWT_SECRET') || 'test-jwt-secret')}` };
    await prisma.user.create({ data: { id: member, email: `${member}@example.invalid`, planStatus: 'active_paid' } });
    threadId = (await prisma.conversationThread.create({ data: { userId: member, kind: 'concierge' } })).id;
    vi.mocked(generateDashboardConciergeReply).mockReset().mockResolvedValue(reply as never);
    vi.mocked(recordConciergeActionCards).mockClear();
  });
  afterAll(async () => {
    await prisma.domainEvent.deleteMany({ where: { OR: ids.map(id => ({ payload: { path: ['memberId'], equals: id } })) } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    vi.unstubAllEnvs();
  });

  it('holds no transaction while a slow model reply is pending, and other queries keep flowing', async () => {
    const slow = deferred();
    let observed: { idle: number; other: number } | null = null;
    vi.mocked(generateDashboardConciergeReply).mockImplementation(async () => {
      const started = Date.now();
      await prisma.user.count();
      observed = { idle: await idleInTransaction(), other: Date.now() - started };
      await slow.gate;
      return reply as never;
    });
    const body = { text: 'What should I ask?', mode: 'coach', clientRequestId: randomUUID() };
    const pending = Promise.all([0, 1, 2].map(i => request(app).post('/v1/concierge/message').set(auth).send({ ...body, clientRequestId: i ? randomUUID() : body.clientRequestId })));
    await vi.waitFor(() => expect(vi.mocked(generateDashboardConciergeReply)).toHaveBeenCalledTimes(3), { timeout: 5_000 });
    // Three requests are parked on the model; the API still answers other routes promptly.
    const started = Date.now();
    await request(app).get('/v1/concierge/thread?limit=5').set(auth).expect(200);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(observed).toMatchObject({ idle: 0 });
    expect(await idleInTransaction()).toBe(0);
    // The member's message is already stored; the reply is not, so nothing has been answered yet.
    expect((await messagesFor(body.clientRequestId)).map(m => m.role)).toEqual(['user']);
    slow.release();
    const responses = await pending;
    expect(responses.map(r => r.status)).toEqual([200, 200, 200]);
    expect((await messagesFor(body.clientRequestId)).map(m => m.role)).toEqual(['user', 'assistant']);
  });

  it('answers only after the reply commits; a failed save returns one clean error and the retry succeeds', async () => {
    vi.mocked(recordConciergeActionCards).mockRejectedValueOnce(new Error('synthetic commit failure'));
    const body = { text: 'Help me plan Saturday', mode: 'planner', clientRequestId: randomUUID() };
    const failed = await request(app).post('/v1/concierge/message').set(auth).send(body).expect(500);
    expect(failed.body).toEqual({ ok: false, error: 'server error' });
    // Nothing half-written is left behind, so the same request id can be asked again.
    expect(await messagesFor(body.clientRequestId)).toHaveLength(0);
    const retried = await request(app).post('/v1/concierge/message').set(auth).send(body).expect(200);
    expect(retried.body.assistantText).toBe(reply.assistantText);
    expect((await messagesFor(body.clientRequestId)).map(m => m.role)).toEqual(['user', 'assistant']);
    expect(vi.mocked(generateDashboardConciergeReply)).toHaveBeenCalledTimes(2);
  });

  it('returns the same answer for a duplicate clientRequestId, including one sent while the first is in flight', async () => {
    const slow = deferred();
    vi.mocked(generateDashboardConciergeReply).mockImplementation(async () => { await slow.gate; return reply as never; });
    const body = { text: 'Help me say hello', mode: 'comms', clientRequestId: randomUUID() };
    const first = request(app).post('/v1/concierge/message').set(auth).send(body).then(r => r);
    await vi.waitFor(() => expect(vi.mocked(generateDashboardConciergeReply)).toHaveBeenCalledTimes(1), { timeout: 5_000 });
    const duplicate = await request(app).post('/v1/concierge/message').set(auth).send(body).expect(409);
    expect(duplicate.body).toMatchObject({ error: 'REQUEST_IN_PROGRESS', details: { retryable: true } });
    slow.release();
    const original = (await first).body;
    expect(original.ok).toBe(true);
    const replay = await request(app).post('/v1/concierge/message').set(auth).send(body).expect(200);
    // Same message, same action cards, same response shape as the fresh answer.
    expect(replay.body).toEqual(original);
    expect(vi.mocked(generateDashboardConciergeReply)).toHaveBeenCalledTimes(1);
    expect(await messagesFor(body.clientRequestId)).toHaveLength(2);
    await request(app).post('/v1/concierge/message').set(auth).send({ ...body, text: 'Different text' }).expect(409);
  });

  it('lets a retry take over a request that died before it could answer', async () => {
    const clientRequestId = randomUUID();
    await prisma.conversationMessage.create({ data: { threadId, role: 'user', text: 'Still there?', clientRequestId, metadata: { mode: 'coach', requestMatchId: null }, createdAt: new Date(Date.now() - 5 * 60_000) } });
    const res = await request(app).post('/v1/concierge/message').set(auth).send({ text: 'Still there?', mode: 'coach', clientRequestId }).expect(200);
    expect(res.body.assistantText).toBe(reply.assistantText);
    expect((await messagesFor(clientRequestId)).map(m => m.role)).toEqual(['user', 'assistant']);
  });
});
