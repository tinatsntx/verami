import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../db/prisma';
import { readMemberMembership } from './memberMembership';
import { fetchPaypalSubscription } from './paypalClient';
import { applyMembershipStatus } from './membershipService';
vi.mock('./paypalClient', () => ({ fetchPaypalSubscription: vi.fn() }));
vi.mock('./membershipService', async original => ({ ...await original<typeof import('./membershipService')>(), applyMembershipStatus: vi.fn() }));
const user = { id: 'owner', planStatus: 'inactive', membershipActiveUntil: null, membershipSource: null, paypalSubscriptionId: null, stripeSubscriptionId: null };
describe('member-safe existing membership projection', () => {
  beforeEach(() => { vi.spyOn(prisma.user, 'findUnique').mockResolvedValue(user as never); vi.spyOn(prisma.paypalSubscription, 'upsert').mockResolvedValue({} as never); vi.spyOn(prisma.paypalSubscription, 'findUnique').mockResolvedValue(null); });
  afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllEnvs(); });
  it('returns free benefits and exact shared photo limits without purchase actions', async () => {
    vi.stubEnv('PROFILE_PHOTO_LIMIT_FREE', '4');
    expect(await readMemberMembership('owner')).toMatchObject({ tier: 'FREE_CORE', status: 'inactive', photoLimit: 4, billingProvider: 'none', managementURL: null });
    expect(fetchPaypalSubscription).not.toHaveBeenCalled();
  });
  it.each(['active_trial', 'active_paid', 'past_due', 'canceled'])('preserves %s and makes unknown billing explicit', async planStatus => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ ...user, planStatus } as never);
    expect(await readMemberMembership('owner')).toMatchObject({ status: planStatus, billingProvider: 'unknown', managementURL: null });
  });
  it.each(['FOUNDING', 'REFERRAL'])('does not invent recurring billing from %s access', async membershipSource => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ ...user, planStatus: 'active_paid', membershipSource } as never);
    expect(await readMemberMembership('owner')).toMatchObject({ billingProvider: 'none', managementURL: null });
  });
  it('distinguishes a Stripe subscription from a membership source', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ ...user, planStatus: 'active_paid', membershipSource: 'FOUNDING', stripeSubscriptionId: 'private-id' } as never);
    expect(await readMemberMembership('owner')).toMatchObject({ billingProvider: 'stripe', managementURL: null });
  });
  it('does not label unrecognized provider state as confirmed free billing', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ ...user, planStatus: 'unrecognized' } as never);
    expect(await readMemberMembership('owner')).toMatchObject({ status: 'unknown', billingProvider: 'unknown' });
  });
  it('reconciles PayPal and strips payer, plan, and subscription identifiers', async () => {
    vi.stubEnv('PAYPAL_BASE_URL', 'https://api-m.paypal.com');
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ ...user, paypalSubscriptionId: 'I-PRIVATE' } as never);
    vi.mocked(fetchPaypalSubscription).mockResolvedValue({ id: 'I-PRIVATE', custom_id: 'owner', plan_id: 'P-PRIVATE', status: 'ACTIVE', subscriber: { payer_id: 'payer-private' }, billing_info: { last_payment: { time: new Date().toISOString() }, next_billing_time: '2026-12-01T00:00:00Z' } } as never);
    const result = await readMemberMembership('owner');
    expect(result).toMatchObject({ tier: 'MEMBER', billingProvider: 'paypal', refreshStatus: 'current', status: 'active_paid', managementURL: 'https://www.paypal.com/myaccount/autopay/', nextBillingAt: '2026-12-01T00:00:00.000Z' });
    expect(JSON.stringify(result)).not.toMatch(/I-PRIVATE|P-PRIVATE|payer-private/);
    expect(applyMembershipStatus).toHaveBeenCalled();
    expect(vi.mocked(fetchPaypalSubscription).mock.calls[0][1]).toBeInstanceOf(AbortSignal);
  });
  it('retains cached status during a delayed provider refresh and refuses another owner', async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ ...user, planStatus: 'past_due', paypalSubscriptionId: 'I-PRIVATE' } as never);
    vi.mocked(fetchPaypalSubscription).mockRejectedValue(new Error('timeout'));
    expect(await readMemberMembership('owner')).toMatchObject({ status: 'past_due', billingProvider: 'paypal', refreshStatus: 'unavailable' });
    vi.mocked(prisma.paypalSubscription.findUnique).mockResolvedValue({ userId: 'other', subscriptionId: 'I-PRIVATE' } as never);
    await expect(readMemberMembership('owner')).rejects.toMatchObject({ statusCode: 403 });
  });
});
