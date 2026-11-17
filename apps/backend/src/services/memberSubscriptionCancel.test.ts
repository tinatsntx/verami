import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./paypalClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./paypalClient')>()),
  getPaypalSubscriptionStatus: vi.fn(),
  cancelPaypalSubscription: vi.fn(),
}));

import { PaypalApiError, cancelPaypalSubscription, getPaypalSubscriptionStatus } from './paypalClient';
import {
  SUBSCRIPTION_CANCEL_REASON,
  cancelMemberPaypalSubscriptions,
  listSubscriptionsNeedingPaypalCall,
} from './memberSubscriptionCancel';

async function run(client: any, id: string) {
  return (await cancelMemberPaypalSubscriptions(client, id)).summary;
}

const userId = '00000000-0000-0000-0000-0000000000d1';
const getStatus = vi.mocked(getPaypalSubscriptionStatus);
const cancel = vi.mocked(cancelPaypalSubscription);

function fakeClient(
  rows: Array<{ subscriptionId: string; status: string }>,
  userSubscriptionId: string | null = null,
) {
  return {
    paypalSubscription: { findMany: vi.fn(async () => rows) },
    user: { findUnique: vi.fn(async () => ({ paypalSubscriptionId: userSubscriptionId })) },
  } as any;
}

const empty = { cancelled: 0, alreadyInactive: 0, notBillable: 0, failed: 0 };
let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  getStatus.mockReset();
  cancel.mockReset();
  log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('cancelMemberPaypalSubscriptions', () => {
  it('makes no PayPal call for a member without a subscription', async () => {
    const client = fakeClient([]);
    expect(await run(client, userId)).toEqual(empty);
    expect(client.paypalSubscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId } }),
    );
    expect(getStatus).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
  });

  it.each(['CANCELLED', 'EXPIRED', 'cancelled'])(
    'trusts a local %s status without calling PayPal',
    async (status) => {
      const summary = await run(
        fakeClient([{ subscriptionId: 'I-LOCAL', status }]),
        userId,
      );
      expect(summary).toEqual({ ...empty, alreadyInactive: 1 });
      expect(getStatus).not.toHaveBeenCalled();
      expect(cancel).not.toHaveBeenCalled();
    },
  );

  it.each(['ACTIVE', 'SUSPENDED'])('cancels a subscription PayPal reports %s', async (status) => {
    getStatus.mockResolvedValue(status);
    cancel.mockResolvedValue(undefined);

    const summary = await run(
      fakeClient([{ subscriptionId: 'I-BILLABLE', status: 'ACTIVE' }]),
      userId,
    );

    expect(summary).toEqual({ ...empty, cancelled: 1 });
    expect(getStatus).toHaveBeenCalledWith('I-BILLABLE');
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith('I-BILLABLE', "Account deleted at the member's request");
    expect(SUBSCRIPTION_CANCEL_REASON).toBe("Account deleted at the member's request");
  });

  it.each(['CANCELLED', 'EXPIRED'])('does nothing when PayPal already reports %s', async (status) => {
    getStatus.mockResolvedValue(status);
    const summary = await run(
      fakeClient([{ subscriptionId: 'I-GONE', status: 'ACTIVE' }]),
      userId,
    );
    expect(summary).toEqual({ ...empty, alreadyInactive: 1 });
    expect(cancel).not.toHaveBeenCalled();
  });

  it.each(['APPROVAL_PENDING', 'APPROVED'])('does not cancel a %s subscription (not billable yet)', async (status) => {
    getStatus.mockResolvedValue(status);
    const summary = await run(
      fakeClient([{ subscriptionId: 'I-PENDING', status: 'APPROVAL_PENDING' }]),
      userId,
    );
    expect(summary).toEqual({ ...empty, notBillable: 1 });
    expect(cancel).not.toHaveBeenCalled();
  });

  it('treats a subscription PayPal does not know (404) as not billable', async () => {
    getStatus.mockRejectedValue(new PaypalApiError(404));
    const summary = await run(
      fakeClient([{ subscriptionId: 'I-UNKNOWN', status: 'ACTIVE' }]),
      userId,
    );
    expect(summary).toEqual({ ...empty, notBillable: 1 });
    expect(cancel).not.toHaveBeenCalled();
  });

  it('fails on an unknown PayPal status', async () => {
    getStatus.mockResolvedValue('SOMETHING_NEW');
    const summary = await run(
      fakeClient([{ subscriptionId: 'I-ODD', status: 'ACTIVE' }]),
      userId,
    );
    expect(summary).toEqual({ ...empty, failed: 1 });
    expect(cancel).not.toHaveBeenCalled();
  });

  it.each([
    ['a network error', new TypeError('fetch failed for payer@example.test')],
    ['a timeout', Object.assign(new Error('The operation was aborted'), { name: 'TimeoutError' })],
    ['a 401', new PaypalApiError(401)],
    ['a 503', new PaypalApiError(503)],
  ])('fails when the lookup throws %s', async (_label, error) => {
    getStatus.mockRejectedValue(error);
    const summary = await run(
      fakeClient([{ subscriptionId: 'I-LOOKUP', status: 'ACTIVE' }]),
      userId,
    );
    expect(summary).toEqual({ ...empty, failed: 1 });
    expect(cancel).not.toHaveBeenCalled();
  });

  it('fails when the cancel throws anything but 422', async () => {
    getStatus.mockResolvedValue('ACTIVE');
    cancel.mockRejectedValue(new PaypalApiError(500));
    const summary = await run(
      fakeClient([{ subscriptionId: 'I-CANCEL500', status: 'ACTIVE' }]),
      userId,
    );
    expect(summary).toEqual({ ...empty, failed: 1 });
    expect(getStatus).toHaveBeenCalledTimes(1);
  });

  it('counts a 422 cancel as already inactive when PayPal then reports CANCELLED', async () => {
    getStatus.mockResolvedValueOnce('ACTIVE').mockResolvedValueOnce('CANCELLED');
    cancel.mockRejectedValue(new PaypalApiError(422));
    const summary = await run(
      fakeClient([{ subscriptionId: 'I-RACE', status: 'ACTIVE' }]),
      userId,
    );
    expect(summary).toEqual({ ...empty, alreadyInactive: 1 });
    expect(getStatus).toHaveBeenCalledTimes(2);
  });

  it('fails a 422 cancel when PayPal still reports the subscription billable', async () => {
    getStatus.mockResolvedValue('SUSPENDED');
    cancel.mockRejectedValue(new PaypalApiError(422));
    const summary = await run(
      fakeClient([{ subscriptionId: 'I-STUCK', status: 'ACTIVE' }]),
      userId,
    );
    expect(summary).toEqual({ ...empty, failed: 1 });
  });

  it("includes users.paypalSubscriptionId when it has no paypal_subscriptions row, once", async () => {
    getStatus.mockResolvedValue('ACTIVE');
    cancel.mockResolvedValue(undefined);
    const summary = await run(
      fakeClient([{ subscriptionId: 'I-ROW', status: 'ACTIVE' }], 'I-USERONLY'),
      userId,
    );
    expect(summary).toEqual({ ...empty, cancelled: 2 });
    expect(cancel.mock.calls.map(([id]) => id)).toEqual(['I-ROW', 'I-USERONLY']);

    cancel.mockClear();
    await run(
      fakeClient([{ subscriptionId: 'I-ROW', status: 'ACTIVE' }], 'I-ROW'),
      userId,
    );
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('keeps PayPal error details out of the summary and logs one sanitized line per failure', async () => {
    const secret = 'payer-name payer@example.test';
    getStatus.mockImplementation(async (id: string) => {
      if (id === 'I-NET') throw new Error(`PayPal request failed (500): ${secret}`);
      return 'ACTIVE';
    });
    cancel.mockRejectedValue(Object.assign(new PaypalApiError(503), { extra: secret }));

    const summary = await run(
      fakeClient([
        { subscriptionId: 'I-NET', status: 'ACTIVE' },
        { subscriptionId: 'I-503', status: 'ACTIVE' },
      ]),
      userId,
    );

    expect(summary).toEqual({ ...empty, failed: 2 });
    expect(JSON.stringify(summary)).not.toContain('example.test');
    const lines = log.mock.calls.map(([line]) => String(line));
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).not.toContain('example.test');
      expect(line).not.toContain('payer-name');
      expect(line).not.toContain(userId);
    }
    expect(JSON.parse(lines[0])).toEqual({
      event: 'account_deletion.subscription_cancel_failed',
      subscriptionId: 'I-NET',
      step: 'lookup',
      code: 'Error',
      httpStatus: null,
    });
    expect(JSON.parse(lines[1])).toEqual({
      event: 'account_deletion.subscription_cancel_failed',
      subscriptionId: 'I-503',
      step: 'cancel',
      code: 'http_error',
      httpStatus: 503,
    });
  });

  it('lists the ids needing a PayPal call: not locally inactive, plus users.paypalSubscriptionId', async () => {
    const client = fakeClient(
      [
        { subscriptionId: 'I-DONE', status: 'CANCELLED' },
        { subscriptionId: 'I-LIVE', status: 'ACTIVE' },
      ],
      'I-USERONLY',
    );
    expect(await listSubscriptionsNeedingPaypalCall(client, userId)).toEqual(['I-LIVE', 'I-USERONLY']);
    expect(await listSubscriptionsNeedingPaypalCall(fakeClient([], 'I-DONE'), userId)).toEqual(['I-DONE']);
    expect(
      await listSubscriptionsNeedingPaypalCall(fakeClient([{ subscriptionId: 'I-DONE', status: 'EXPIRED' }], 'I-DONE'), userId),
    ).toEqual([]);
  });

  it('defers without any PayPal call when external calls are not allowed', async () => {
    const result = await cancelMemberPaypalSubscriptions(
      fakeClient([{ subscriptionId: 'I-LIVE', status: 'ACTIVE' }]),
      userId,
      { allowExternalCalls: false },
    );
    expect(result).toEqual({ summary: empty, checkedIds: [], deferred: true });
    expect(getStatus).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();

    const inactiveOnly = await cancelMemberPaypalSubscriptions(
      fakeClient([{ subscriptionId: 'I-DONE', status: 'CANCELLED' }]),
      userId,
      { allowExternalCalls: false },
    );
    expect(inactiveOnly).toEqual({ summary: { ...empty, alreadyInactive: 1 }, checkedIds: [], deferred: false });
  });

  it('returns the ids it checked', async () => {
    getStatus.mockResolvedValue('ACTIVE');
    cancel.mockResolvedValue(undefined);
    const result = await cancelMemberPaypalSubscriptions(
      fakeClient([{ subscriptionId: 'I-DONE', status: 'CANCELLED' }, { subscriptionId: 'I-LIVE', status: 'ACTIVE' }]),
      userId,
    );
    expect(result).toEqual({ summary: { ...empty, cancelled: 1, alreadyInactive: 1 }, checkedIds: ['I-LIVE'], deferred: false });
  });
});
