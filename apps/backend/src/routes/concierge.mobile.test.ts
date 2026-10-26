import { assertJourneyTestDatabase } from '../testUtils/assertJourneyTestDatabase';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { describeDb } from '../testUtils/describeDb';
import { getOptionalEnv } from '../shared/env';
import { generateDashboardConciergeReply, DASHBOARD_CONCIERGE_SYSTEM_PROMPT } from '../services/dashboardConcierge';
vi.mock('../services/dashboardConcierge', async original => ({ ...await original<object>(), generateDashboardConciergeReply: vi.fn(async () => ({ assistantText: 'Review these ideas and choose what feels like you.', suggestions: ['What’s a book you enjoyed recently?'], source: 'fallback', latencyMs: 1 })) }));
vi.mock('../services/conciergeOperatorContext', () => ({ buildConciergeOperatorContext: vi.fn(async () => ({ context: {} })) }));

describeDb('native Vera approvals and context', () => {
  const id = randomUUID(), app = createApp();
  const token = jwt.sign({ sub: id }, getOptionalEnv('JWT_SECRET') || 'test-jwt-secret');
  const auth = { Authorization: `Bearer ${token}` };
  beforeAll(async () => {
    assertJourneyTestDatabase();
    vi.stubEnv('CONCIERGE_MODE', 'all');
    await prisma.user.create({ data: { id, email: `${id}@example.invalid`, planStatus: 'active_paid' } });
    const thread = await prisma.conversationThread.create({ data: { userId: id, kind: 'concierge' } });
    await prisma.conversationMessage.createMany({ data: Array.from({ length: 125 }, (_, i) => ({ threadId: thread.id, role: 'user', text: `Earlier thought ${i}`, createdAt: new Date(Date.now() - (125 - i) * 1000) })) });
  });
  afterAll(async () => {
    await prisma.domainEvent.deleteMany({ where: { payload: { path: ['memberId'], equals: id } } });
    await prisma.user.deleteMany({ where: { id } }); vi.unstubAllEnvs();
  });
  it('paginates complete Vera history from the newest messages', async () => {
    const latest = await request(app).get('/v1/concierge/thread?limit=100').set(auth).expect(200);
    expect(latest.body.thread.messages.at(-1).text).toBe('Earlier thought 124');
    const older = await request(app).get('/v1/concierge/thread').query({ limit: 100, before: latest.body.thread.nextCursor }).set(auth).expect(200);
    expect(older.body.thread.messages).toHaveLength(25);
  });
  it('returns typed editable drafts, audits them, and never sends to another member', async () => {
    const body = { text: 'Help me say hello', mode: 'comms', clientRequestId: randomUUID() };
    const response = await request(app).post('/v1/concierge/message').set(auth).send(body).expect(200);
    expect(response.body.actionCards[0]).toMatchObject({ kind: 'message_draft', requiresConfirm: true });
    const again = await request(app).post('/v1/concierge/message').set(auth).send(body).expect(200);
    expect(again.body.threadMessage.id).toBe(response.body.threadMessage.id);
    const stored = await request(app).get('/v1/concierge/thread?limit=2').set(auth).expect(200);
    expect(stored.body.thread.messages.find((message: { id: string }) => message.id === response.body.requestMessage.id)).toMatchObject({ role: 'user', text: body.text });
    expect(again.body.requestMessage).toEqual(response.body.requestMessage);
    expect(await prisma.agentSuggestion.count({ where: { memberId: id } })).toBe(1);
    expect(await prisma.matchMessage.count({ where: { senderId: id } })).toBe(0);
    expect(await prisma.domainEvent.count({ where: { aggregateId: response.body.actionCards[0].id } })).toBe(1);
    const call = vi.mocked(generateDashboardConciergeReply).mock.calls[0][0];
    expect(call.history.at(-1)?.text).toBe(body.text); expect(call.history[0].text).not.toBe('Earlier thought 0');
    await request(app).post('/v1/concierge/message').set(auth).send({ ...body, text: 'Different text' }).expect(409);
  });
  it('honors rollout flags and rejects unauthorized connection context', async () => {
    vi.stubEnv('CONCIERGE_MODE', 'off');
    const response = await request(app).post('/v1/concierge/message').set(auth).send({ text: 'Help with my profile', mode: 'profile' }).expect(200);
    expect(response.body.actionCards).toEqual([]);
    await request(app).post('/v1/concierge/message').set(auth).send({ text: 'Read their conversation', mode: 'comms', context: { matchId: randomUUID() } }).expect(404);
  });
  it('keeps truthfulness, boundaries, and approval requirements in the generation contract', () => {
    expect(DASHBOARD_CONCIERGE_SYSTEM_PROMPT).toContain('Never invent profile details');
    expect(DASHBOARD_CONCIERGE_SYSTEM_PROMPT).toContain('Never pressure anyone');
    expect(DASHBOARD_CONCIERGE_SYSTEM_PROMPT).toContain('Never send messages');
    expect(DASHBOARD_CONCIERGE_SYSTEM_PROMPT).toContain('scoring keys');
  });
});
