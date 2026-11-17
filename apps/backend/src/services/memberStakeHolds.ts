import type { DateStake, Prisma, Stake, StakeIntent } from '../prismaClient';
import type { MemberMatchScope } from './memberMatchData';

/**
 * Upper bound on how long a provider authorization can still hold money, measured from
 * authorizedAt (createdAt when never authorized). PayPal authorizations are valid for
 * 29 days (stakeService.ts PAYPAL_AUTH_VALID_DAYS); Stripe holds are shorter.
 */
export const STAKE_HOLD_VALIDITY_DAYS = 30;

export type StakeHoldClass = 'settled' | 'open';

const DAY_MS = 24 * 60 * 60 * 1000;

function beyondValidityWindow(anchor: Date, now: Date): boolean {
  return now.getTime() - anchor.getTime() >= STAKE_HOLD_VALIDITY_DAYS * DAY_MS;
}

// Statuses written by dateStakeService/routes/dateStakes.ts; anything else is unknown.
const KNOWN_DATE_STAKE_STATUSES = new Set(['pending', 'failed', 'released_one', 'released_both']);

/**
 * Settled only when the code shows no live PayPal hold can exist. Deletion never voids,
 * captures or releases money, so anything unclassifiable is "open" and waits.
 */
export function classifyDateStakeHold(
  stake: Pick<
    DateStake,
    | 'status'
    | 'ruleOutcome'
    | 'paypalOrderId'
    | 'paypalAuthorizationId'
    | 'authorizedAt'
    | 'createdAt'
  >,
  now: Date,
): StakeHoldClass {
  if (beyondValidityWindow(stake.authorizedAt ?? stake.createdAt, now)) return 'settled';
  // Never sent to PayPal: no order id means no authorization could have been created.
  if (
    !stake.paypalOrderId &&
    !stake.paypalAuthorizationId &&
    !stake.authorizedAt &&
    KNOWN_DATE_STAKE_STATUSES.has(stake.status)
  ) {
    return 'settled';
  }
  // Only written after every void on the order succeeded.
  if (stake.status === 'failed' && stake.ruleOutcome === 'authorization_voided') return 'settled';
  return 'open';
}

const TERMINAL_STAKE_INTENT_STATUSES = new Set(['captured', 'voided', 'expired']);

export function classifyStakeIntentHold(
  intent: Pick<
    StakeIntent,
    | 'status'
    | 'stripePaymentIntentId'
    | 'paypalOrderId'
    | 'paypalAuthorizationId'
    | 'authExpiresAt'
    | 'createdAt'
  >,
  now: Date,
): StakeHoldClass {
  if (TERMINAL_STAKE_INTENT_STATUSES.has(intent.status)) return 'settled';
  if (intent.authExpiresAt) {
    if (intent.authExpiresAt.getTime() <= now.getTime()) return 'settled';
  } else if (beyondValidityWindow(intent.createdAt, now)) {
    return 'settled';
  }
  if (
    intent.status === 'pending_approval' &&
    !intent.stripePaymentIntentId &&
    !intent.paypalOrderId &&
    !intent.paypalAuthorizationId
  ) {
    return 'settled';
  }
  return 'open';
}

/** No code writes `stakes`; a Stripe reference is treated as a possible hold. */
export function classifyLegacyStakeHold(
  stake: Pick<Stake, 'stripePi' | 'createdAt'>,
  now: Date,
): StakeHoldClass {
  if (!stake.stripePi) return 'settled';
  return beyondValidityWindow(stake.createdAt, now) ? 'settled' : 'open';
}

/**
 * Counts stakes that may still hold a live payment authorization: date stakes where the
 * member is a party or on the member's matches, and stakes / stake intents of the member
 * or on those matches' dates (either member's).
 */
export async function countOpenMemberStakes(
  tx: Prisma.TransactionClient,
  userId: string,
  scope: MemberMatchScope,
  now: Date,
): Promise<number> {
  const byDate = scope.dateIds.length ? [{ dateId: { in: scope.dateIds } }] : [];
  const dateStakeScope = {
    OR: [
      { initiatorId: userId },
      { counterpartId: userId },
      ...(scope.matchIds.length ? [{ matchId: { in: scope.matchIds } }] : []),
    ],
  };
  const lockTargets = await tx.dateStake.findMany({ where: dateStakeScope, select: { id: true } });
  if (!lockTargets.length) return countOpenStakesAndIntents(tx, userId, byDate, now);
  // Stake flows serialize on this row lock and only authorize an order stored on the row, so
  // holding it until our transaction ends means the rows read below cannot change before deletion.
  for (const { id } of lockTargets) {
    await tx.$queryRaw`SELECT id FROM date_stakes WHERE id = ${id}::uuid FOR UPDATE`;
  }
  const dateStakes = await tx.dateStake.findMany({
    where: dateStakeScope,
    select: {
      status: true,
      ruleOutcome: true,
      paypalOrderId: true,
      paypalAuthorizationId: true,
      authorizedAt: true,
      createdAt: true,
    },
  });
  return (
    dateStakes.filter((row) => classifyDateStakeHold(row, now) === 'open').length +
    (await countOpenStakesAndIntents(tx, userId, byDate, now))
  );
}

// stake_intents and stakes have no row-lock convention in the code; they are read as is.
async function countOpenStakesAndIntents(
  tx: Prisma.TransactionClient,
  userId: string,
  byDate: { dateId: { in: string[] } }[],
  now: Date,
): Promise<number> {
  const stakes = await tx.stake.findMany({
    where: { OR: [{ userId }, ...byDate] },
    select: { stripePi: true, createdAt: true },
  });
  const intents = await tx.stakeIntent.findMany({
    where: { OR: [{ userId }, ...byDate] },
    select: {
      status: true,
      stripePaymentIntentId: true,
      paypalOrderId: true,
      paypalAuthorizationId: true,
      authExpiresAt: true,
      createdAt: true,
    },
  });
  return (
    stakes.filter((row) => classifyLegacyStakeHold(row, now) === 'open').length +
    intents.filter((row) => classifyStakeIntentHold(row, now) === 'open').length
  );
}
