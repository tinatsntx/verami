import { afterAll, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { prisma } from '../db/prisma';
import { errorHandler } from '../middleware/errors';
import { memberInteractionGuard } from '../middleware/memberInteraction';
import { memberBlocksRouter } from '../routes/memberBlocks';
import {
  blockMember,
  excludedMemberIds,
  lockMemberPair,
  memberPairIsBlocked,
} from './memberBlocks';
const describeDb =
  process.env.DATABASE_URL && process.env.SKIP_DB_TESTS !== '1' ? describe : describe.skip;
const ids: string[] = [],
  matchIds: string[] = [];
async function person() {
  const u = await prisma.user.create({
    data: { email: `block-test-${crypto.randomUUID()}@example.com` },
  });
  ids.push(u.id);
  return u.id;
}
function appFor(id: string) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id };
    next();
  });
  app.use('/blocks', memberBlocksRouter);
  app.use(memberInteractionGuard);
  app.use((_req, res) => res.json({ ok: true }));
  app.use(errorHandler({ error: () => undefined }));
  return app;
}
describeDb('member blocking', () => {
  afterAll(async () => {
    await prisma.match.deleteMany({ where: { id: { in: matchIds } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  });
  it('closes existing chats and excludes both members from introductions', async () => {
    const a = await person(),
      b = await person();
    const match = await prisma.match.create({
      data: {
        a,
        b,
        status: 'chat_open',
        aChatConfirmedAt: new Date(),
        bChatConfirmedAt: new Date(),
      },
    });
    matchIds.push(match.id);
    await blockMember(a, b);
    await blockMember(a, b);
    expect(await excludedMemberIds(a)).toContain(b);
    expect(await excludedMemberIds(b)).toContain(a);
    expect(await prisma.match.findUnique({ where: { id: match.id } })).toMatchObject({
      status: 'chat_closed',
      aChatConfirmedAt: null,
      bChatConfirmedAt: null,
    });
    for (const viewer of [a, b]) {
      expect((await request(appFor(viewer)).get(`/matches/${match.id}/profile`)).status).toBe(404);
      expect((await request(appFor(viewer)).get(`/chat/messages?matchId=${match.id}`)).status).toBe(
        404,
      );
      expect(
        (
          await request(appFor(viewer))
            .post('/chat/messages')
            .send({ matchId: match.id, body: 'hello' })
        ).status,
      ).toBe(404);
      expect(
        (
          await request(appFor(viewer))
            .post('/chat/consent')
            .send({ targetUserId: viewer === a ? b : a })
        ).status,
      ).toBe(404);
    }
  });
  it('lists only outgoing blocks; another user cannot remove them', async () => {
    const a = await person(),
      b = await person();
    await blockMember(a, b);
    expect((await request(appFor(a)).get('/blocks')).body.items).toHaveLength(1);
    expect((await request(appFor(b)).get('/blocks')).body.items).toHaveLength(0);
    await request(appFor(b)).delete(`/blocks/${a}`);
    expect(await memberPairIsBlocked(a, b)).toBe(true);
    await request(appFor(a)).delete(`/blocks/${b}`);
    expect(await memberPairIsBlocked(a, b)).toBe(false);
  });
  it('does not remove the other member’s independent block', async () => {
    const a = await person(),
      b = await person();
    await blockMember(a, b);
    await blockMember(b, a);
    await request(appFor(a)).delete(`/blocks/${b}`);
    expect(await memberPairIsBlocked(a, b)).toBe(true);
  });
  it('rejects self blocking and malformed targets', async () => {
    const a = await person();
    await expect(blockMember(a, a)).rejects.toMatchObject({ statusCode: 400 });
    expect(
      (await request(appFor(a)).post('/blocks').send({ targetUserId: 'invalid' })).status,
    ).toBe(400);
  });
  it('enforces exclusion inside a serialized message operation', async () => {
    const a = await person(),
      b = await person();
    await blockMember(a, b);
    const permitted = await prisma.$transaction(async (tx) => {
      await lockMemberPair(tx, a, b);
      return !(await memberPairIsBlocked(a, b, tx));
    });
    expect(permitted).toBe(false);
  });
  it('cascades blocks when an account is erased', async () => {
    const a = await person(),
      b = await person();
    await blockMember(a, b);
    await prisma.user.delete({ where: { id: b } });
    expect(await excludedMemberIds(a)).toEqual([]);
  });
});
