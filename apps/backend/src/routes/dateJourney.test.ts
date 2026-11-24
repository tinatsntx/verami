import { assertJourneyTestDatabase } from '../testUtils/assertJourneyTestDatabase';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeAll, afterAll, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../db/prisma';
import { getOptionalEnv } from '../shared/env';
import { describeDb } from '../testUtils/describeDb';
import { blockMember } from '../services/memberBlocks';

describeDb('two-member date journey with private follow-up', () => {
  const ids = [randomUUID(), randomUUID(), randomUUID()], app = createApp();
  const tokens = ids.map(sub => jwt.sign({ sub }, getOptionalEnv('JWT_SECRET') || 'test-jwt-secret'));
  const auth = (i = 0) => ({ Authorization: `Bearer ${tokens[i]}` });
  let matchId: string, latest: any;
  const route = () => `/v1/me/matches/${matchId}/journey`;
  const version = () => ({ planId: latest?.id ?? null, updatedAt: latest?.updatedAt ?? null });
  const propose = (date: Date, v = version()) => ({ ...v, action: 'propose', activity: 'Coffee and a bookstore', venue: 'Public bookshop, Austin', startsAt: date.toISOString() });
  beforeAll(async () => {
    assertJourneyTestDatabase();
    vi.stubEnv('NATIVE_JOURNEY_ENABLED', 'true');
    for (const id of ids) await prisma.user.create({ data: { id, email: `${id}@example.invalid`, intakeComplete: true, planStatus: 'active_paid', phoneVerified: true, phoneVerifiedAt: new Date(), selfieStatus: 'approved' } });
    const match = await prisma.match.create({ data: { a: ids[0], b: ids[1], status: 'chat_open', aChatConfirmedAt: new Date(), bChatConfirmedAt: new Date(), chatOpenedAt: new Date() } }); matchId = match.id;
  });
  afterAll(async () => { await prisma.match.deleteMany({ where: { id: matchId } }); await prisma.adminAudit.deleteMany({ where: { entityId: matchId } }); await prisma.domainEvent.deleteMany({ where: { aggregateId: matchId } }); await prisma.user.deleteMany({ where: { id: { in: ids } } }); vi.unstubAllEnvs(); });
  it('requires a mutual conversation and denies outsiders', async () => {
    await request(app).get(route()).set(auth(2)).expect(404);
    await prisma.match.update({ where: { id: matchId }, data: { bChatConfirmedAt: null } });
    await request(app).post(route()).set(auth()).send(propose(new Date(Date.now() + 86400_000))).expect(403);
    await prisma.match.update({ where: { id: matchId }, data: { bChatConfirmedAt: new Date() } });
  });
  it('records a proposal without inventing the other member’s approval', async () => {
    const result = await request(app).post(route()).set(auth()).send(propose(new Date(Date.now() + 86400_000))).expect(200); latest = result.body.plan;
    expect(latest.sharedStatus).toBe('awaiting_response'); expect(latest.yourResponse).toBe('confirm_interest');
    const other = await request(app).get(route()).set(auth(1)).expect(200); expect(other.body.plan.yourResponse).toBeNull();
  });
  it('supports change requests, resets approvals on revision, and rejects stale responses', async () => {
    const original = version();
    await request(app).post(route()).set(auth(1)).send({ ...version(), action: 'respond', intent: 'need_different_time' }).expect(200);
    const next = await request(app).post(route()).set(auth()).send(propose(new Date(Date.now() + 2 * 86400_000))).expect(200); latest = next.body.plan;
    expect(latest.sharedStatus).toBe('awaiting_response');
    expect((await request(app).get(route()).set(auth(1))).body.plan.yourResponse).toBeNull();
    await request(app).post(route()).set(auth(1)).send({ ...original, action: 'respond', intent: 'confirm_interest' }).expect(409);
    const accepted = await request(app).post(route()).set(auth(1)).send({ ...version(), action: 'respond', intent: 'confirm_interest' }).expect(200);
    expect(accepted.body.plan.sharedStatus).toBe('agreed');
  });
  it('cancels and creates a new, earlier plan that both website and app select', async () => {
    await request(app).post(route()).set(auth(1)).send({ ...version(), action: 'cancel' }).expect(200);
    latest = (await request(app).get(route()).set(auth())).body.plan;
    expect(latest.sharedStatus).toBe('cancelled');
    await request(app).post(route()).set(auth()).send({ ...version(), action: 'respond', intent: 'confirm_interest' }).expect(409);
    const newPlan = await request(app).post(route()).set(auth()).send(propose(new Date(Date.now() + 3600_000))).expect(200);
    expect(newPlan.body.plan.id).not.toBe(latest.id); latest = newPlan.body.plan;
    const website = await request(app).get('/v1/me/connections').set(auth()).expect(200);
    expect(website.body.connections[0].plan.id).toBe(latest.id);
  });
  it('shares day-of logistics without revealing private help signals', async () => {
    await request(app).post(route()).set(auth()).send({ ...version(), action: 'check_in', kind: 'running_late' }).expect(200);
    expect((await request(app).get(route()).set(auth(1))).body.plan.partnerCheckIn).toBe('running_late');
    await request(app).post(route()).set(auth()).send({ ...version(), action: 'check_in', kind: 'help_me' }).expect(200);
    expect((await request(app).get(route()).set(auth(1))).body.plan.partnerCheckIn).toBeNull();
  });
  it('gates follow-up by date time, keeps ratings private, and reveals second-date interest only after both agree', async () => {
    const feedback = { ...version(), action: 'feedback', followUpInterest: 'yes', connection: 5, logistics: 4, feltSafe: 5, notes: 'A private detail for Verami only' };
    await request(app).post(route()).set(auth()).send(feedback).expect(409);
    await prisma.datePlan.update({ where: { id: latest.id }, data: { startsAt: new Date(Date.now() - 3600_000) } });
    latest = (await request(app).get(route()).set(auth())).body.plan;
    await request(app).post(route()).set(auth()).send({ ...feedback, ...version() }).expect(200);
    await request(app).post(route()).set(auth()).send({ ...version(), action: 'outcome', intent: 'happened_and_interested' }).expect(200);
    const other = await request(app).get(route()).set(auth(1)).expect(200);
    expect(other.body.plan.currentUserFeedback).toBeNull(); expect(other.body.plan.outcomeAlignment).toBeNull();
    expect(JSON.stringify(other.body)).not.toMatch(/private detail|followUpInterest|happened_and_interested/);
    const both = await request(app).post(route()).set(auth(1)).send({ ...version(), action: 'outcome', intent: 'happened_and_interested' }).expect(200);
    expect(both.body.plan.outcomeAlignment.status).toBe('mutual_second_date_ready');
    await request(app).post(route()).set(auth()).send({ ...version(), action: 'next_step', intent: 'help_me_plan_second_date' }).expect(409);
    await request(app).post(route()).set(auth()).send({ ...version(), action: 'review_next_step' }).expect(200);
    await request(app).post(route()).set(auth()).send({ ...version(), action: 'next_step', intent: 'help_me_plan_second_date' }).expect(200);
  });
  it('immediately blocks every journey read and write after a member blocks the connection', async () => {
    await blockMember(ids[0], ids[1]);
    for (const i of [0, 1]) { await request(app).get(route()).set(auth(i)).expect(404); await request(app).post(route()).set(auth(i)).send({ ...version(), action: 'outcome', intent: 'happened_not_sure' }).expect(404); }
  });
});
