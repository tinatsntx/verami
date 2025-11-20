import Stripe from "stripe";

import { getEnv } from "./env.js";

const stripeApiVersion = getEnv("STRIPE_API_VERSION") as Stripe.StripeConfig["apiVersion"];

export const STRIPE_API_VERSION = stripeApiVersion;

export function createStripeClient(secretOverride?: string) {
  const key = secretOverride ?? getEnv("STRIPE_SECRET_KEY");
  return new Stripe(key, { apiVersion: stripeApiVersion });
}

export const stripe = createStripeClient();
