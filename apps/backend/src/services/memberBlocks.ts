import { Prisma } from '../prismaClient';
import { prisma } from '../db/prisma';
import { AppError } from '../middleware/errors';

export const memberPair = (a: string, b: string) => ({
  OR: [
    { blockerId: a, blockedId: b },
    { blockerId: b, blockedId: a },
  ],
});
export async function lockMemberPair(tx: Prisma.TransactionClient, a: string, b: string) {
  const pair = [a, b].sort().join(':');
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${pair}, 0))::text`;
}
export async function memberPairIsBlocked(
  a: string,
  b: string,
  db: Pick<Prisma.TransactionClient, 'memberBlock'> = prisma,
) {
  return Boolean(
    await db.memberBlock.findFirst({ where: memberPair(a, b), select: { blockerId: true } }),
  );
}
export async function excludedMemberIds(userId: string): Promise<string[]> {
  const rows = await prisma.memberBlock.findMany({
    where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
    select: { blockerId: true, blockedId: true },
  });
  return rows.map((row) => (row.blockerId === userId ? row.blockedId : row.blockerId));
}
export async function blockMember(userId: string, targetUserId: string) {
  if (userId === targetUserId)
    throw new AppError(400, 'INVALID_TARGET', 'You cannot block yourself.');
  if (!(await prisma.user.findUnique({ where: { id: targetUserId }, select: { id: true } })))
    throw new AppError(404, 'NOT_FOUND', 'Member unavailable.');
  await prisma.$transaction(async (tx) => {
    await lockMemberPair(tx, userId, targetUserId);
    await tx.memberBlock.upsert({
      where: { blockerId_blockedId: { blockerId: userId, blockedId: targetUserId } },
      create: { blockerId: userId, blockedId: targetUserId },
      update: {},
    });
    await tx.match.updateMany({
      where: {
        OR: [
          { a: userId, b: targetUserId },
          { b: userId, a: targetUserId },
        ],
      },
      data: { status: 'chat_closed', aChatConfirmedAt: null, bChatConfirmedAt: null },
    });
    if (process.env.NATIVE_JOURNEY_ENABLED === 'true') {
      const matches = await tx.match.findMany({ where: { OR: [{ a: userId, b: targetUserId }, { a: targetUserId, b: userId }] }, select: { id: true } });
      await tx.mobileDelivery.updateMany({ where: { status: 'pending', event: { matchId: { in: matches.map(m => m.id) } } }, data: { status: 'cancelled' } });
    }
    await tx.matchSlate.deleteMany({ where: { userId: { in: [userId, targetUserId] } } });
  });
  return { ok: true };
}
