export const VERAMI_PLAN_CODE = "verami_monthly";
export const TRIAL_DAYS = 7;
export const STAKE_AMOUNT_CENTS = 500;

export type PaypalConfig = {
  clientId: string;
  clientSecret: string;
  webhookId: string;
  baseUrl: string;
};

export type PaymentsConfig = {
  planCode: string;
  trialDays: number;
  stakeAmountCents: number;
  paypal: PaypalConfig;
};
