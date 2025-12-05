import { STAKE_AMOUNT_CENTS, TRIAL_DAYS, VERAMI_PLAN_CODE, type PaymentsConfig } from "@duet/shared";

import { getOptionalEnv } from "../shared/env.js";

export const paymentsConfig: PaymentsConfig = {
  planCode: VERAMI_PLAN_CODE,
  trialDays: TRIAL_DAYS,
  stakeAmountCents: STAKE_AMOUNT_CENTS,
  paypal: {
    clientId: requireEnv("PAYPAL_CLIENT_ID"),
    clientSecret: requireEnv("PAYPAL_CLIENT_SECRET"),
    webhookId: requireEnv("PAYPAL_WEBHOOK_ID"),
    baseUrl: getOptionalEnv("PAYPAL_BASE_URL") ?? "https://api-m.sandbox.paypal.com",
  },
};

const providerRaw = (getOptionalEnv("PAYMENTS_PROVIDER") ?? "paypal").toLowerCase();
export const paymentsProvider: "paypal" | "stripe" = providerRaw === "stripe" ? "stripe" : "paypal";
export const stripeEnabled = paymentsProvider === "stripe";

function requireEnv(name: string): string {
  const value = getOptionalEnv(name as any);
  if (!value) {
    if (process.env.NODE_ENV === "test") {
      return `test-${name.toLowerCase()}`;
    }
    throw new Error(`Missing env var: ${name}`);
  }
  return value;
}
