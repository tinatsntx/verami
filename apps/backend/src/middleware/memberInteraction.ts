import { prisma } from '../db/prisma';
import { AppError, asyncHandler } from './errors';
import { memberPairIsBlocked } from '../services/memberBlocks';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Protect direct profile, chat, consent and date-plan URLs, including old links.
export const memberInteractionGuard = asyncHandler(async (req, _res, next) => {
  const userId = req.user?.id;
  if (!userId) return next();
  let target = req.body?.targetUserId;
  const matchId =
    req.body?.matchId ?? req.query.matchId ?? req.path.match(/^\/matches\/([^/]+)(?:\/|$)/)?.[1];
  if (typeof matchId === 'string' && uuid.test(matchId)) {
    const match = await prisma.match.findUnique({
      where: { id: matchId },
      select: { a: true, b: true },
    });
    if (match?.a === userId) target = match.b;
    else if (match?.b === userId) target = match.a;
  }
  if (
    typeof target === 'string' &&
    uuid.test(target) &&
    (await memberPairIsBlocked(userId, target))
  ) {
    throw new AppError(404, 'CONNECTION_UNAVAILABLE', 'This connection is no longer available.');
  }
  next();
});
