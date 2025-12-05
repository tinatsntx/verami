import Stripe from "stripe";

import { getOptionalEnv } from "./env.js";

const stripeApiVersion = (getOptionalEnv("STRIPE_API_VERSION") as Stripe.StripeConfig["apiVersion"]) ?? "2023-10-16";

export const STRIPE_API_VERSION = stripeApiVersion;

let cachedStripe: Stripe | null = null;

export function hasStripeConfig(): boolean {
  return Boolean(getOptionalEnv("STRIPE_SECRET_KEY") ?? getOptionalEnv("STRIPE_SECRET"));
}

export function getStripeClient(secretOverride?: string): Stripe {
  const key = secretOverride ?? getOptionalEnv("STRIPE_SECRET_KEY") ?? getOptionalEnv("STRIPE_SECRET");
  if (!key) {
    throw new Error("Stripe not configured");
  }
  if (secretOverride) {
    return new Stripe(secretOverride, { apiVersion: stripeApiVersion });
  }
  if (!cachedStripe) {
    cachedStripe = new Stripe(key, { apiVersion: stripeApiVersion });
  }
  return cachedStripe;
}
