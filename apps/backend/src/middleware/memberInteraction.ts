import type { RequestParamHandler } from 'express';
import { prisma } from '../db/prisma';
import { AppError, asyncHandler } from './errors';
import { memberPairIsBlocked } from '../services/memberBlocks';
// Any id Postgres accepts as a uuid, so no valid id can skip the check.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const connectionUnavailable = () =>
  new AppError(404, 'CONNECTION_UNAVAILABLE', 'This connection is no longer available.');

// Normalize an id the way route validation will (trim), and fail closed on anything else.
function collectIds(into: Set<string>, raw: unknown) {
  if (raw === undefined || raw === null) return;
  for (const value of Array.isArray(raw) ? raw : [raw]) {
    if (typeof value !== 'string') throw connectionUnavailable();
    const id = value.trim().toLowerCase();
    if (!id) continue;
    if (!uuid.test(id)) throw connectionUnavailable();
    into.add(id);
  }
}

function pathMatchId(path: string): string | undefined {
  const segment = path.match(/^\/matches\/([^/]+)(?:\/|$)/)?.[1];
  if (segment === undefined) return undefined;
  try {
    return decodeURIComponent(segment);
  } catch {
    throw connectionUnavailable();
  }
}

/** Returns the other member of a match the caller is in; fails closed when the id is malformed, unknown, foreign or blocked. */
export async function assertMatchInteractionAllowed(userId: string, matchId: string) {
  const id = matchId.trim().toLowerCase();
  if (!uuid.test(id)) throw connectionUnavailable();
  const match = await prisma.match.findUnique({ where: { id }, select: { a: true, b: true } });
  const other = match?.a === userId ? match.b : match?.b === userId ? match.a : null;
  if (!other || (await memberPairIsBlocked(userId, other))) throw connectionUnavailable();
  return other;
}

// Protect direct profile, chat, consent and date-plan URLs, including old links.
// Every id a handler could read (path, query, body, padded or repeated) is checked, so a decoy cannot stand in for the real one.
export const memberInteractionGuard = asyncHandler(async (req, _res, next) => {
  const userId = req.user?.id;
  if (!userId) return next();
  const matchIds = new Set<string>();
  const targets = new Set<string>();
  collectIds(matchIds, req.body?.matchId);
  collectIds(matchIds, req.query.matchId);
  collectIds(matchIds, pathMatchId(req.path));
  collectIds(targets, req.body?.targetUserId);
  collectIds(targets, req.query.targetUserId);
  for (const matchId of matchIds) targets.add(await assertMatchInteractionAllowed(userId, matchId));
  for (const target of targets) {
    if (target !== userId && (await memberPairIsBlocked(userId, target))) throw connectionUnavailable();
  }
  next();
});

/** `router.param('matchId', …)`: checks the exact decoded id Express hands the route handler. */
export const memberMatchParam: RequestParamHandler = (req, _res, next, value) => {
  const userId = req.user?.id;
  if (!userId) return next();
  assertMatchInteractionAllowed(userId, String(value)).then(() => next(), next);
};

/** `router.param('id', …)` for date-stake routes: resolve the pair behind the stake. Cancel stays open so a hold can still be released after a block. */
export const dateStakeParam: RequestParamHandler = (req, _res, next, value) => {
  const userId = req.user?.id;
  const stakeId = String(value).trim();
  if (!userId || !uuid.test(stakeId) || /\/cancel\/?$/.test(req.path)) return next();
  prisma.dateStake
    .findUnique({ where: { id: stakeId }, select: { initiatorId: true, counterpartId: true } })
    .then(async (stake) => {
      const other = stake?.initiatorId === userId ? stake.counterpartId : stake?.counterpartId === userId ? stake.initiatorId : null;
      if (other && (await memberPairIsBlocked(userId, other))) throw connectionUnavailable();
      next();
    })
    .catch(next);
};
