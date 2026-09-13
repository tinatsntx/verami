import { readPaypalMembership } from './paypalMembership';
import { getProfilePhotoLimit } from './memberBenefits';

export async function readMemberMembership(userId: string) {
  const snapshot = await readPaypalMembership(userId);
  const { membership } = snapshot;
  const tier = membership.tier === 'FREE' ? 'FREE_CORE' : membership.tier === 'FOUNDING_VERIFIED' ? 'FOUNDING' : 'MEMBER';
  const billingProvider = snapshot.hasSubscription ? 'paypal' : snapshot.hasStripeSubscription ? 'stripe' : membership.membershipSource === 'REFERRAL' || membership.membershipSource === 'FOUNDING' || (snapshot.statusKnown && membership.planStatus === 'inactive') ? 'none' : 'unknown';
  const sandbox = (process.env.PAYPAL_BASE_URL ?? 'https://api-m.sandbox.paypal.com').includes('sandbox');
  return {
    tier, status: snapshot.statusKnown ? membership.planStatus : 'unknown', source: membership.membershipSource,
    photoLimit: getProfilePhotoLimit(tier), billingProvider,
    nextBillingAt: membership.subscription?.nextBillingTime ?? null, expiresAt: snapshot.expiresAt,
    refreshStatus: snapshot.refreshStatus,
    managementURL: billingProvider === 'paypal' ? `https://www.${sandbox ? 'sandbox.' : ''}paypal.com/myaccount/autopay/` : null,
    benefits: tier === 'FREE_CORE'
      ? ['Profile and curated introductions', 'Messaging after mutual approval', 'Existing verification and safety protections']
      : ['Higher curated-drop cadence and queue priority', 'Priority concierge handling', 'Existing verification and safety protections'],
  };
}
