import { STAKE_AMOUNT_CENTS, TRIAL_DAYS, VERAMI_PLAN_CODE, type PaymentsConfig } from "@duet/shared";

import { getOptionalEnv } from "../shared/env.js";

type PaymentsProvider = "paypal" | "stripe" | "none";
type PaypalEnvironment = "sandbox" | "live";

const resolvePaymentsProvider = (): PaymentsProvider => {
  const provider = getOptionalEnv("PAYMENTS_PROVIDER");
  if (provider === "stripe" || provider === "none") {
    return provider;
  }
  return "paypal";
};

export const paymentsProvider: PaymentsProvider = resolvePaymentsProvider();
// Stripe is intentionally disabled; Date Stakes only uses PayPal holds.
export const stripeEnabled = false;

const resolvePaypalEnvironment = (): PaypalEnvironment => {
  const raw = getOptionalEnv("PAYPAL_ENV");
  if (typeof raw === "string" && raw.trim().toLowerCase() === "live") {
    return "live";
  }
  return "sandbox";
};

const resolvePaypalBaseUrl = (): string => {
  const explicit = getOptionalEnv("PAYPAL_BASE_URL");
  if (explicit) {
    return explicit;
  }
  return resolvePaypalEnvironment() === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";
};

const resolvePaypalConfig = () => {
  if (paymentsProvider === "paypal") {
    return {
      clientId: requireEnv("PAYPAL_CLIENT_ID"),
      clientSecret: requireEnv("PAYPAL_CLIENT_SECRET"),
      webhookId: requireEnv("PAYPAL_WEBHOOK_ID"),
      baseUrl: resolvePaypalBaseUrl(),
    };
  }

  return {
    clientId: "disabled",
    clientSecret: "disabled",
    webhookId: "disabled",
    baseUrl: resolvePaypalBaseUrl(),
  };
};

export const paymentsConfig: PaymentsConfig = {
  planCode: VERAMI_PLAN_CODE,
  trialDays: TRIAL_DAYS,
  stakeAmountCents: STAKE_AMOUNT_CENTS,
  paypal: resolvePaypalConfig(),
};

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
