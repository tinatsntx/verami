import type { DateStake } from '../prismaClient';
import { prisma } from '../db/prisma';
import { AppError } from '../middleware/errors';
import {
  authorizeOrder,
  createHold,
  getApprovalLink,
  getOrder,
  voidAuthorization,
  type PaypalAmount,
  type PaypalOrder,
} from '../paypal/stakeClient';
import { assertParticipant } from './dateStakeService';
import { emitStakeStatusChanged } from './domainEvents';
import { recordMatchRankingOutcomeForUsers } from './matchOutcomeTracking';

const validProviderId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Z0-9]{1,36}$/.test(value);

function amountMatches(amount: PaypalAmount | undefined, stake: DateStake): boolean {
  if (
    !amount ||
    amount.currency_code !== stake.currency.toUpperCase() ||
    typeof amount.value !== 'string'
  )
    return false;
  const parts = /^(0|[1-9]\d*)\.(\d{2})$/.exec(amount.value);
  return Boolean(parts && BigInt(parts[1]) * 100n + BigInt(parts[2]) === BigInt(stake.amountCents));
}

function assertOrder(order: PaypalOrder, stake: DateStake, orderId: string): void {
  const unit = order.purchase_units?.[0];
  if (
    order.id !== orderId ||
    order.intent !== 'AUTHORIZE' ||
    order.purchase_units?.length !== 1 ||
    unit?.custom_id !== stake.id ||
    !amountMatches(unit.amount, stake)
  ) {
    throw new AppError(
      409,
      'paypal_order_mismatch',
      'PayPal order does not match this Date Stake.',
    );
  }
}

function authorizationFor(order: PaypalOrder, stake: DateStake, orderId: string) {
  const authorizations = order.purchase_units?.[0]?.payments?.authorizations;
  const authorization = authorizations?.[0];
  if (
    order.id !== orderId ||
    order.purchase_units?.length !== 1 ||
    authorizations?.length !== 1 ||
    !validProviderId(authorization?.id) ||
    authorization.status !== 'CREATED' ||
    !amountMatches(authorization.amount, stake)
  ) {
    throw new AppError(
      409,
      'paypal_authorization_mismatch',
      'PayPal authorization does not match this Date Stake.',
    );
  }
  return authorization;
}

const cleanupRequired = 'authorization_cleanup_required';
const retainsAuthorization = (stake: DateStake) =>
  stake.status === 'released_one' ||
  (stake.status === 'released_both' && stake.ruleOutcome === 'one_show');
const requiresRelease = (stake: DateStake) =>
  stake.status === 'released_both' &&
  ['both_show', 'grace_cancel'].includes(stake.ruleOutcome ?? '');
const preservesCompletedAuthorization = (stake: DateStake) =>
  retainsAuthorization(stake) ||
  // Unknown completed outcomes need an explicit policy decision, never a void.
  (stake.status === 'released_both' && !requiresRelease(stake));

const eligible = (stake: DateStake) => ({
  id: stake.id,
  status: 'pending',
  initiatorOptIn: true,
  counterpartOptIn: true,
  amountCents: stake.amountCents,
  currency: stake.currency,
  paypalAuthorizationId: null,
  ruleOutcome: stake.ruleOutcome,
});

async function voidUncommittedAuthorization(
  stake: DateStake,
  orderId: string,
  authorizationId: string,
) {
  // Retain the provider reference even if voiding fails so cancellation can retry
  // releasing the hold. Never claim an uncommitted hold is authorized locally.
  const claimed = await prisma.dateStake.updateMany({
    where: { id: stake.id, paypalOrderId: orderId, paypalAuthorizationId: null },
    data: { paypalAuthorizationId: authorizationId },
  });
  const current = await prisma.dateStake.findUnique({ where: { id: stake.id } });
  // Completion can win before either a successful or a failed reference claim.
  if (current && preservesCompletedAuthorization(current)) return null;
  if (!claimed.count) {
    if (
      current?.status === 'authorized' &&
      current.initiatorOptIn &&
      current.counterpartOptIn &&
      current.ruleOutcome !== cleanupRequired &&
      current.paypalOrderId === orderId &&
      current.paypalAuthorizationId === authorizationId
    )
      return current;
    if (
      current &&
      (current.paypalOrderId !== orderId || current.paypalAuthorizationId !== authorizationId)
    ) {
      throw new AppError(409, 'stake_state_changed');
    }
    if (current?.status === 'authorized') {
      await reconcileIneligibleStake(current);
      return null;
    }
  }
  // The fallback also needs durable ownership: a completion may race a
  // rejected provider response or a pending authorization commit.
  const cleanupStake = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM date_stakes WHERE id = ${stake.id}::uuid FOR UPDATE`;
    const latest = await tx.dateStake.findUnique({ where: { id: stake.id } });
    if (!latest || latest.paypalOrderId !== orderId) throw new AppError(409, 'stake_state_changed');
    if (latest.status === 'pending') {
      await tx.dateStake.updateMany({
        where: { id: stake.id, status: 'pending', paypalOrderId: orderId },
        data: { ruleOutcome: cleanupRequired },
      });
    }
    return latest;
  });
  if (preservesCompletedAuthorization(cleanupStake)) return null;
  if (cleanupStake.status === 'authorized') {
    if (
      cleanupStake.initiatorOptIn &&
      cleanupStake.counterpartOptIn &&
      cleanupStake.ruleOutcome !== cleanupRequired
    )
      return cleanupStake;
    await reconcileIneligibleStake(cleanupStake);
    return null;
  }
  try {
    await voidAuthorization(authorizationId);
  } catch {
    throw new AppError(
      503,
      'authorization_cleanup_required',
      'Retry this Date Stake authorization to release its PayPal hold.',
    );
  }
  await prisma.$transaction(async (tx) => {
    const changed = await tx.dateStake.updateMany({
      where: {
        id: stake.id,
        status: 'pending',
        paypalOrderId: orderId,
        paypalAuthorizationId: authorizationId,
        ruleOutcome: cleanupRequired,
      },
      data: { status: 'failed', ruleOutcome: 'authorization_voided' },
    });
    if (changed.count)
      await emitStakeStatusChanged(tx, {
        stakeId: stake.id,
        matchId: stake.matchId,
        status: 'failed',
        previousStatus: 'pending',
      });
  });
  return null;
}

export async function reconcileIneligibleStake(stake: DateStake): Promise<void> {
  if (preservesCompletedAuthorization(stake)) return;
  const orderId = stake.paypalOrderId;
  if (!validProviderId(orderId)) return;
  const reused = await prisma.dateStake.findFirst({
    where: { id: { not: stake.id }, paypalOrderId: orderId },
    select: { id: true },
  });
  if (reused) throw new AppError(409, 'paypal_order_reused');
  const order = await getOrder(orderId);
  const authorizations = [...(order.purchase_units?.[0]?.payments?.authorizations ?? [])];
  try {
    assertOrder(order, stake, orderId);
  } catch (error) {
    // Older accepted orders had no custom_id. Compatibility is release-only:
    // verify the exact persisted authorization on its saved order, never adopt
    // another ID or relax the strict new-authorization path below.
    const unit = order.purchase_units?.[0];
    const saved = authorizations.find((auth) => auth.id === stake.paypalAuthorizationId);
    if (
      order.id !== orderId ||
      order.intent !== 'AUTHORIZE' ||
      order.purchase_units?.length !== 1 ||
      (unit?.custom_id != null && unit.custom_id !== '') ||
      !amountMatches(unit?.amount, stake) ||
      !validProviderId(stake.paypalAuthorizationId) ||
      !saved ||
      (saved.amount != null && !amountMatches(saved.amount, stake))
    )
      throw error;
    const reusedAuthorization = await prisma.dateStake.findFirst({
      where: { id: { not: stake.id }, paypalAuthorizationId: saved.id },
      select: { id: true },
    });
    if (reusedAuthorization) throw new AppError(409, 'paypal_authorization_reused');
    await cleanupBoundOrderAuthorizations(stake, orderId, [saved]);
    return;
  }
  // A lost provider response can leave only our durable, already-bound reference.
  if (
    validProviderId(stake.paypalAuthorizationId) &&
    !authorizations.some((auth) => auth.id === stake.paypalAuthorizationId)
  ) {
    authorizations.push({ id: stake.paypalAuthorizationId, status: 'UNKNOWN' });
  }
  await cleanupBoundOrderAuthorizations(stake, orderId, authorizations);
}

async function cleanupBoundOrderAuthorizations(
  stake: DateStake,
  orderId: string,
  authorizations: NonNullable<
    NonNullable<PaypalOrder['purchase_units']>[number]['payments']
  >['authorizations'] = [],
): Promise<void> {
  const terminalStatuses = new Set(['VOIDED', 'CAPTURED', 'DENIED', 'EXPIRED']);
  const authorizationIds = [
    ...new Set(
      authorizations
        .filter(
          (authorization) =>
            validProviderId(authorization.id) && !terminalStatuses.has(authorization.status),
        )
        .map((authorization) => authorization.id!),
    ),
  ];
  if (!authorizationIds.length && !authorizations.some((auth) => auth.status === 'VOIDED')) return;

  // Keep a reference for cancellation retries, without using the single saved
  // authorization as a gate for other holds on this verified, bound order.
  if (authorizationIds.length) {
    await prisma.dateStake.updateMany({
      where: { id: stake.id, paypalOrderId: orderId, paypalAuthorizationId: null },
      data: { paypalAuthorizationId: authorizationIds[0] },
    });
  }
  // Claim cleanup durably before provider I/O, so a renewed opt-in cannot
  // accept a hold while its void is in flight (even after a timeout or crash).
  const current = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM date_stakes WHERE id = ${stake.id}::uuid FOR UPDATE`;
    const latest = await tx.dateStake.findUnique({ where: { id: stake.id } });
    if (!latest || latest.paypalOrderId !== orderId) throw new AppError(409, 'stake_state_changed');
    if (preservesCompletedAuthorization(latest)) return null;
    if (
      latest.status === 'authorized' &&
      latest.initiatorOptIn &&
      latest.counterpartOptIn &&
      latest.ruleOutcome !== cleanupRequired &&
      validProviderId(latest.paypalAuthorizationId)
    )
      return { stake: latest, preservedAuthorizationId: latest.paypalAuthorizationId };
    if (['pending', 'authorized'].includes(latest.status)) {
      await tx.dateStake.updateMany({
        where: { id: stake.id, status: latest.status, paypalOrderId: orderId },
        data: { ruleOutcome: cleanupRequired },
      });
    }
    return { stake: latest, preservedAuthorizationId: null };
  });
  if (!current) return;
  try {
    for (const authorizationId of authorizationIds) {
      // A concurrent retry may already own one valid hold. Only rejected extra
      // IDs are uncommitted; they must not invalidate or void that accepted hold.
      if (authorizationId !== current.preservedAuthorizationId)
        await voidAuthorization(authorizationId);
    }
  } catch {
    throw new AppError(
      503,
      cleanupRequired,
      'Retry this Date Stake request to release all holds on its PayPal order.',
    );
  }
  // Only report completion after every void succeeds, preserving cancellation.
  if (current.preservedAuthorizationId || !['pending', 'authorized'].includes(current.stake.status))
    return;
  await prisma.$transaction(async (tx) => {
    const changed = await tx.dateStake.updateMany({
      where: {
        id: stake.id,
        status: current.stake.status,
        paypalOrderId: orderId,
        ruleOutcome: cleanupRequired,
      },
      data: { status: 'failed', ruleOutcome: 'authorization_voided' },
    });
    if (changed.count)
      await emitStakeStatusChanged(tx, {
        stakeId: stake.id,
        matchId: stake.matchId,
        status: 'failed',
        previousStatus: current.stake.status,
      });
  });
}

export async function authorizeDateStake(input: {
  stakeId: string;
  userId: string;
  orderId?: string;
  returnBase: string;
  requestId?: string | null;
}) {
  const stake = await assertParticipant(input.stakeId, input.userId);
  if (!stake) throw new AppError(404, 'stake_not_found', 'Date Stake not found.');
  if (input.orderId && input.orderId !== stake.paypalOrderId)
    throw new AppError(409, 'paypal_order_mismatch');
  if (preservesCompletedAuthorization(stake)) throw new AppError(409, 'stake_not_pending');
  if (
    !['pending', 'authorized'].includes(stake.status) ||
    !stake.initiatorOptIn ||
    !stake.counterpartOptIn ||
    stake.ruleOutcome === cleanupRequired
  ) {
    // A lost provider response can race cancellation or withdrawal. Reconcile
    // only the already-bound order, releasing any hold without reviving state.
    await reconcileIneligibleStake(stake);
    if (stake.ruleOutcome === cleanupRequired) throw new AppError(409, 'authorization_voided');
    if (!['pending', 'authorized'].includes(stake.status))
      throw new AppError(409, 'stake_not_pending');
    throw new AppError(400, 'both_participants_must_opt_in');
  }

  let orderId = stake.paypalOrderId;
  if (!orderId) {
    if (stake.status !== 'pending' || stake.paypalAuthorizationId)
      throw new AppError(409, 'stake_not_pending');
    const order = await createHold(stake.amountCents, stake.currency, {
      customId: stake.id,
      requestId: `date-stake:${stake.id}`,
      returnUrl: `${input.returnBase}/stakes?stakeId=${encodeURIComponent(stake.id)}&approved=1`,
      cancelUrl: `${input.returnBase}/stakes?stakeId=${encodeURIComponent(stake.id)}&cancelled=1`,
    });
    if (!validProviderId(order.id)) throw new AppError(502, 'paypal_order_invalid');
    orderId = order.id;
    await prisma.dateStake.updateMany({
      where: { ...eligible(stake), paypalOrderId: null },
      data: { paypalOrderId: orderId },
    });
    const current = await prisma.dateStake.findUnique({ where: { id: stake.id } });
    if (
      !current ||
      current.status !== 'pending' ||
      current.paypalOrderId !== orderId ||
      !current.initiatorOptIn ||
      !current.counterpartOptIn
    )
      throw new AppError(409, 'stake_state_changed');
    const approvalUrl = getApprovalLink(order);
    if (approvalUrl)
      return { ok: true, stake: current!, orderId, approvalUrl, requiresApproval: true };
  }
  if (!validProviderId(orderId)) throw new AppError(409, 'paypal_order_invalid');
  const reused = await prisma.dateStake.findFirst({
    where: { id: { not: stake.id }, paypalOrderId: orderId },
    select: { id: true },
  });
  if (reused) throw new AppError(409, 'paypal_order_reused');
  const order = await getOrder(orderId);
  assertOrder(order, stake, orderId);
  const existing = order.purchase_units?.[0]?.payments?.authorizations;
  if (stake.status === 'authorized' && !existing?.length)
    throw new AppError(409, 'paypal_authorization_mismatch');
  if (!existing?.length && !['APPROVED', 'COMPLETED'].includes(order.status)) {
    return {
      ok: false,
      error: 'payer_approval_required',
      orderId,
      approvalUrl: getApprovalLink(order),
    };
  }
  let authorized = order;
  if (!existing?.length) {
    try {
      authorized = await authorizeOrder(orderId);
    } catch {
      try {
        authorized = await getOrder(orderId);
        assertOrder(authorized, stake, orderId);
      } catch {
        throw new AppError(
          503,
          'authorization_reconciliation_required',
          'Retry to check the existing PayPal order.',
        );
      }
    }
  }
  let authorization: ReturnType<typeof authorizationFor>;
  try {
    authorization = authorizationFor(authorized, stake, orderId);
  } catch (error) {
    // Keep the existing fail-safe void for a lone PENDING/PENDING_REVIEW
    // authorization, pending an explicit payment-policy decision. Rejected
    // multiple/malformed holds use this same verified-order cleanup path.
    if (authorized.id === orderId && authorized.purchase_units?.length === 1) {
      await cleanupBoundOrderAuthorizations(
        stake,
        orderId,
        authorized.purchase_units[0].payments?.authorizations ?? [],
      );
    }
    throw error;
  }
  if (stake.status === 'authorized') {
    if (stake.paypalAuthorizationId !== authorization.id) {
      await cleanupBoundOrderAuthorizations(stake, orderId, [authorization]);
      throw new AppError(409, 'paypal_authorization_mismatch');
    }
    const current = await prisma.dateStake.findUnique({ where: { id: stake.id } });
    if (
      !current ||
      current.status !== 'authorized' ||
      !current.initiatorOptIn ||
      !current.counterpartOptIn ||
      current.ruleOutcome === cleanupRequired ||
      current.paypalOrderId !== orderId ||
      current.paypalAuthorizationId !== authorization.id
    )
      throw new AppError(409, 'stake_state_changed');
    return { ok: true, stake: current, orderId, authorizationId: authorization.id };
  }

  let updated: DateStake;
  try {
    updated = await prisma.$transaction(async (tx) => {
      const reusedAuthorization = await tx.dateStake.findFirst({
        where: { id: { not: stake.id }, paypalAuthorizationId: authorization.id },
        select: { id: true },
      });
      if (reusedAuthorization) throw new AppError(409, 'paypal_authorization_reused');
      const result = await tx.dateStake.updateMany({
        where: { ...eligible(stake), paypalOrderId: orderId },
        data: {
          status: 'authorized',
          paypalAuthorizationId: authorization.id,
          authorizedAt: new Date(),
        },
      });
      if (!result.count) throw new AppError(409, 'stake_state_changed');
      const current = await tx.dateStake.findUniqueOrThrow({ where: { id: stake.id } });
      await emitStakeStatusChanged(tx, {
        stakeId: current.id,
        matchId: current.matchId,
        status: current.status,
        previousStatus: 'pending',
      });
      return current;
    });
  } catch (error) {
    if (error instanceof AppError && error.code === 'paypal_authorization_reused') throw error;
    const current = await prisma.dateStake.findUnique({ where: { id: stake.id } });
    if (
      current?.status === 'authorized' &&
      current.initiatorOptIn &&
      current.counterpartOptIn &&
      current.ruleOutcome !== cleanupRequired &&
      current.paypalOrderId === orderId &&
      current.paypalAuthorizationId === authorization.id
    ) {
      return { ok: true, stake: current, orderId, authorizationId: authorization.id };
    }
    const concurrent = await voidUncommittedAuthorization(stake, orderId, authorization.id);
    if (concurrent)
      return { ok: true, stake: concurrent, orderId, authorizationId: authorization.id };
    throw error;
  }
  await recordMatchRankingOutcomeForUsers({
    userIds: [updated.initiatorId, updated.counterpartId],
    type: 'date_stake_authorized',
    meta: { stakeId: updated.id, matchId: updated.matchId, status: updated.status },
    requestId: input.requestId ?? null,
  });
  return { ok: true, stake: updated, orderId, authorizationId: authorization.id };
}
