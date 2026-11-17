import type { Prisma } from '../prismaClient';
import { PaypalApiError, cancelPaypalSubscription, getPaypalSubscriptionStatus } from './paypalClient';

export const SUBSCRIPTION_CANCEL_REASON = "Account deleted at the member's request";

export type MemberSubscriptionCancelSummary = {
  cancelled: number;
  alreadyInactive: number;
  notBillable: number;
  failed: number;
};

type Outcome = keyof MemberSubscriptionCancelSummary;
type Step = 'lookup' | 'cancel' | 'recheck';

const INACTIVE = new Set(['CANCELLED', 'EXPIRED']);
const BILLABLE = new Set(['ACTIVE', 'SUSPENDED']);
const NOT_YET_BILLABLE = new Set(['APPROVAL_PENDING', 'APPROVED']);
const SAFE_CODE = /^[A-Za-z0-9_.:-]{1,64}$/;

class SubscriptionStepError extends Error {
  constructor(
    readonly step: Step,
    readonly failure: unknown,
  ) {
    super('subscription_step_failed');
  }
}

function normalize(status: string | null | undefined): string {
  return typeof status === 'string' ? status.trim().toUpperCase() : '';
}

/** PayPal's status, or null when PayPal does not know the subscription (404). */
async function lookup(subscriptionId: string, step: Step): Promise<string | null> {
  try {
    return normalize(await getPaypalSubscriptionStatus(subscriptionId));
  } catch (error) {
    if (error instanceof PaypalApiError && error.status === 404) return null;
    throw new SubscriptionStepError(step, error);
  }
}

// Only a code and the HTTP status are logged: PayPal errors and bodies can hold payer data.
function logFailure(subscriptionId: string, step: Step, error: unknown) {
  const httpStatus = error instanceof PaypalApiError ? error.status : null;
  const name = error instanceof Error ? error.name : '';
  const code =
    error instanceof PaypalApiError
      ? 'http_error'
      : typeof error === 'string'
        ? error
        : SAFE_CODE.test(name)
          ? name
          : 'unknown';
  console.error(
    JSON.stringify({
      event: 'account_deletion.subscription_cancel_failed',
      subscriptionId,
      step,
      code,
      httpStatus,
    }),
  );
}

async function settle(subscriptionId: string): Promise<Outcome> {
  try {
    const status = await lookup(subscriptionId, 'lookup');
    if (status === null || NOT_YET_BILLABLE.has(status)) return 'notBillable';
    if (INACTIVE.has(status)) return 'alreadyInactive';
    if (!BILLABLE.has(status)) {
      logFailure(subscriptionId, 'lookup', 'unexpected_subscription_status');
      return 'failed';
    }
    try {
      await cancelPaypalSubscription(subscriptionId, SUBSCRIPTION_CANCEL_REASON);
      return 'cancelled';
    } catch (error) {
      if (!(error instanceof PaypalApiError && error.status === 422)) {
        throw new SubscriptionStepError('cancel', error);
      }
    }
    // 422: PayPal refuses to cancel; it may have been cancelled elsewhere in the meantime.
    const after = await lookup(subscriptionId, 'recheck');
    if (after !== null && INACTIVE.has(after)) return 'alreadyInactive';
    logFailure(subscriptionId, 'recheck', 'cancel_refused');
    return 'failed';
  } catch (error) {
    if (error instanceof SubscriptionStepError) {
      logFailure(subscriptionId, error.step, error.failure);
      return 'failed';
    }
    throw error;
  }
}

type SubscriptionClient = Pick<Prisma.TransactionClient, 'paypalSubscription' | 'user'>;

/**
 * The member's locally known PayPal subscriptions, split into those already CANCELLED/EXPIRED
 * locally and those that need a PayPal call. The only place this rule lives.
 */
async function loadKnownSubscriptions(
  client: SubscriptionClient,
  userId: string,
): Promise<{ needingCall: string[]; locallyInactive: number }> {
  const rows = await client.paypalSubscription.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    select: { subscriptionId: true, status: true },
  });
  const user = await client.user.findUnique({
    where: { id: userId },
    select: { paypalSubscriptionId: true },
  });
  const known: Array<{ subscriptionId: string; status: string | null }> = [...rows];
  const userSubscriptionId = user?.paypalSubscriptionId;
  if (userSubscriptionId && !known.some((row) => row.subscriptionId === userSubscriptionId)) {
    known.push({ subscriptionId: userSubscriptionId, status: null });
  }
  const inactive = known.filter((row) => INACTIVE.has(normalize(row.status)));
  return {
    needingCall: known.filter((row) => !inactive.includes(row)).map((row) => row.subscriptionId),
    locallyInactive: inactive.length,
  };
}

/** Ids of the member's subscriptions that cancelMemberPaypalSubscriptions would ask PayPal about. */
export async function listSubscriptionsNeedingPaypalCall(
  client: SubscriptionClient,
  userId: string,
): Promise<string[]> {
  return (await loadKnownSubscriptions(client, userId)).needingCall;
}

export type MemberSubscriptionCancelResult = {
  summary: MemberSubscriptionCancelSummary;
  /** Ids asked about at PayPal in this call (every one settled unless summary.failed > 0). */
  checkedIds: string[];
  /** True when PayPal calls were needed but not allowed: nothing was called or counted. */
  deferred: boolean;
};

/**
 * Cancels, at PayPal, every subscription known locally for the member that can still bill.
 * Must run outside any transaction. Database errors propagate; PayPal failures are counted.
 * With allowExternalCalls false, it makes no PayPal call and returns deferred when one is needed.
 */
export async function cancelMemberPaypalSubscriptions(
  client: SubscriptionClient,
  userId: string,
  options: { allowExternalCalls?: boolean } = {},
): Promise<MemberSubscriptionCancelResult> {
  const { needingCall, locallyInactive } = await loadKnownSubscriptions(client, userId);
  const summary: MemberSubscriptionCancelSummary = {
    cancelled: 0,
    alreadyInactive: locallyInactive,
    notBillable: 0,
    failed: 0,
  };
  if (needingCall.length && options.allowExternalCalls === false) {
    return { summary, checkedIds: [], deferred: true };
  }
  for (const subscriptionId of needingCall) {
    summary[await settle(subscriptionId)] += 1;
  }
  return { summary, checkedIds: needingCall, deferred: false };
}
