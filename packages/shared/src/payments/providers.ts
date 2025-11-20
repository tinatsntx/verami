export interface MembershipProvider {
  createSubscriptionForUser(userId: string): Promise<{ approveUrl: string }>;
  cancelSubscription(subscriptionId: string): Promise<void>;
}

export interface StakeProvider {
  placeHold(args: { userId: string; dateId: string }): Promise<{ authId: string }>;
  captureHold(authId: string): Promise<void>;
  voidHold(authId: string): Promise<void>;
}
